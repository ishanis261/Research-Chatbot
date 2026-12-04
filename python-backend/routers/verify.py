import logging
from fastapi import APIRouter, Query, HTTPException, Depends
from typing import Dict, Any
from services.academic_discovery import AcademicDiscoveryService
from services.auth import AuthenticatedUser, get_current_user
from services.rate_limiter import rate_limit_dependency
from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.verify")

router = APIRouter(prefix="/verify", tags=["Citation Verification"])
discovery_service = AcademicDiscoveryService()


@router.get("/doi")
async def verify_paper_doi(
    doi: str = Query(..., description="Digital Object Identifier to verify"),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("verify")),
) -> Dict[str, Any]:
    """
    Anti-Hallucination verification endpoint. Resolves DOI against Crossref.
    Guarantees no fake papers or fabricated citations enter the research workspace.
    """
    if not doi.strip():
        raise HTTPException(status_code=400, detail="DOI parameter cannot be empty.")
    try:
        result = await discovery_service.verify_doi(doi)
        return result
    except Exception as exc:
        log_sanitized_error(logger, "Legacy DOI verify failed", exc, level=logging.WARNING)
        raise HTTPException(
            status_code=502,
            detail="DOI verification service is temporarily unavailable.",
        )
