import logging
from fastapi import APIRouter, Query, HTTPException, Depends
from typing import Optional, List, Dict, Any
from services.academic_discovery import AcademicDiscoveryService
from services.auth import AuthenticatedUser, get_current_user
from services.rate_limiter import rate_limit_dependency
from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.discovery")

router = APIRouter(prefix="/discovery", tags=["Academic Discovery"])
discovery_service = AcademicDiscoveryService()


@router.get("/search")
async def search_academic_papers(
    q: str = Query(..., min_length=2, description="Research query or keywords"),
    domain: Optional[str] = Query(None, description="Academic domain filter"),
    source: str = Query("all", description="Source: 'openalex', 'arxiv', or 'all'"),
    limit: int = Query(15, ge=1, le=50),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("search")),
) -> Dict[str, Any]:
    """
    Multi-disciplinary paper discovery engine aggregating verified works
    from OpenAlex and arXiv.
    """
    papers = []
    try:
        if source in ("all", "openalex"):
            openalex_results = await discovery_service.search_openalex(
                query=q,
                limit=limit,
                filter_domain=domain
            )
            papers.extend(openalex_results)

        if source in ("all", "arxiv"):
            arxiv_results = await discovery_service.search_arxiv(
                query=q,
                max_results=limit
            )
            papers.extend(arxiv_results)
    except Exception as exc:
        log_sanitized_error(logger, "Legacy discovery search failed", exc, level=logging.WARNING)
        raise HTTPException(
            status_code=502,
            detail="Academic discovery service is temporarily unavailable.",
        )

    # Sort combined results by citation count or year
    papers.sort(key=lambda p: (p.get("citation_count") or 0, p.get("publication_year") or 0), reverse=True)

    return {
        "query": q,
        "domain": domain,
        "total_results": len(papers),
        "results": papers[:limit]
    }
