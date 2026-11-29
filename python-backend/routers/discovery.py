from fastapi import APIRouter, Query, HTTPException
from typing import Optional, List, Dict, Any
from services.academic_discovery import AcademicDiscoveryService

router = APIRouter(prefix="/discovery", tags=["Academic Discovery"])
discovery_service = AcademicDiscoveryService()


@router.get("/search")
async def search_academic_papers(
    q: str = Query(..., min_length=2, description="Research query or keywords"),
    domain: Optional[str] = Query(None, description="Academic domain filter"),
    source: str = Query("all", description="Source: 'openalex', 'arxiv', or 'all'"),
    limit: int = Query(15, ge=1, le=50)
) -> Dict[str, Any]:
    """
    Multi-disciplinary paper discovery engine aggregating verified works
    from OpenAlex and arXiv.
    """
    papers = []
    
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

    # Sort combined results by citation count or year
    papers.sort(key=lambda p: (p.get("citation_count") or 0, p.get("publication_year") or 0), reverse=True)

    return {
        "query": q,
        "domain": domain,
        "total_results": len(papers),
        "results": papers[:limit]
    }
