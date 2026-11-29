from fastapi import APIRouter, Query, HTTPException
from typing import Dict, Any
from services.academic_discovery import AcademicDiscoveryService

router = APIRouter(prefix="/verify", tags=["Citation Verification"])
discovery_service = AcademicDiscoveryService()


@router.get("/doi")
async def verify_paper_doi(
    doi: str = Query(..., description="Digital Object Identifier to verify")
) -> Dict[str, Any]:
    """
    Anti-Hallucination verification endpoint. Resolves DOI against Crossref.
    Guarantees no fake papers or fabricated citations enter the research workspace.
    """
    result = await discovery_service.verify_doi(doi)
    return result
