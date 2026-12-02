"""
FastAPI Research Router for ResearchMind AI.
Exposes endpoints for multi-disciplinary paper search, single-paper retrieval,
Crossref DOI verification, scholarly sources discovery, and conversational
academic research assistant with real-time paper retrieval.
"""

import asyncio
import logging
from fastapi import APIRouter, Query, HTTPException, Path, Body, Depends
from typing import Optional, List, Dict, Any
from services.models import SearchResponse, NormalizedPaper, SourceInfo, ChatRequest, ChatResponse
from services.aggregator import AcademicAggregator
from services.crossref_client import CrossrefClient
from services.chat_researcher import ChatResearcherService, DocumentNotFoundError
from services.gemini_researcher import GeminiServiceError
from services.rate_limiter import rate_limit_dependency
from services.security import log_sanitized_error
from services.auth import AuthenticatedUser, get_current_user
from services.supabase_store import _is_uuid, supabase_store

logger = logging.getLogger("researchmind.research_router")

router = APIRouter(prefix="/api/research", tags=["Academic Research Engine"])
aggregator = AcademicAggregator()
crossref_client = CrossrefClient()
chat_researcher = ChatResearcherService(aggregator=aggregator)


@router.get("/search", response_model=SearchResponse)
async def search_academic_papers(
    q: str = Query(..., min_length=2, description="Search query keywords, topic, or authors"),
    domain: Optional[str] = Query(None, description="Discipline filter: computer_science_ai, medical_healthcare, etc."),
    year_from: Optional[int] = Query(None, ge=1800, le=2100, description="Minimum publication year"),
    year_to: Optional[int] = Query(None, ge=1800, le=2100, description="Maximum publication year"),
    source: str = Query("all", description="Source filter: all, openalex, arxiv, pubmed, semanticscholar"),
    open_access_only: bool = Query(False, description="Filter only open access full-text papers"),
    page: int = Query(1, ge=1, description="Page number for pagination"),
    limit: int = Query(15, ge=1, le=50, description="Number of results per page"),
    sort_by: str = Query("relevance", description="Sorting criteria: relevance, citations, year"),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("search")),
):
    """
    Multi-source scholarly discovery across OpenAlex, arXiv, PubMed, and Semantic Scholar.
    Deduplicates results and normalizes metadata with strict academic integrity checks.
    """
    if year_from and year_to and year_from > year_to:
        raise HTTPException(status_code=400, detail="year_from cannot be greater than year_to.")

    try:
        response = await aggregator.search(
            query=q,
            domain=domain,
            year_from=year_from,
            year_to=year_to,
            source=source,
            open_access_only=open_access_only,
            page=page,
            limit=limit,
            sort_by=sort_by
        )
        return response
    except Exception as exc:
        log_sanitized_error(logger, "Academic search failed", exc, level=logging.ERROR)
        raise HTTPException(
            status_code=502,
            detail="Academic search is temporarily unavailable. Please try again later.",
        )


@router.post("/chat", response_model=ChatResponse)
async def chat_research_assistant(
    request: ChatRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("chat")),
):
    """
    Conversational Research Assistant powered by Gemini:
    Verifies JWT ownership of workspace/document/session, extracts search intent,
    retrieves relevant PDF chunks or academic papers, persists chat history when
    session_id is provided, and returns a grounded AI synthesis.
    """
    if not request.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    resolved_workspace_title = request.workspace_title
    resolved_workspace_id = request.workspace_id
    if resolved_workspace_id and resolved_workspace_id.strip():
        if _is_uuid(resolved_workspace_id):
            ws = await asyncio.to_thread(
                supabase_store.verify_workspace_ownership, user, resolved_workspace_id.strip()
            )
            resolved_workspace_title = resolved_workspace_title or ws.get("title")
        else:
            resolved_workspace_id = None

    if request.session_id and request.session_id.strip():
        await asyncio.to_thread(
            supabase_store.verify_chat_session_ownership, user, request.session_id.strip()
        )

    try:
        response = await chat_researcher.handle_chat_message(
            message=request.message,
            domain=request.domain or "computer_science_ai",
            document_id=request.document_id,
            history=request.history or [],
            workspace_id=resolved_workspace_id,
            workspace_title=resolved_workspace_title,
            current_user=user,
        )
    except DocumentNotFoundError:
        raise HTTPException(status_code=404, detail="Selected document was not found.")
    except GeminiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        log_sanitized_error(logger, "Unexpected error in /api/research/chat", exc, level=logging.ERROR)
        raise HTTPException(
            status_code=500,
            detail="Unable to complete chat request due to an internal error.",
        )

    if request.session_id and request.session_id.strip():
        try:
            await asyncio.to_thread(
                supabase_store.append_chat_exchange,
                user,
                request.session_id.strip(),
                request.message,
                response.model_dump(),
                request.domain or "computer_science_ai",
                request.document_id,
                resolved_workspace_id,
                not request.is_retry,
            )
        except Exception as exc:
            log_sanitized_error(logger, "Failed to persist chat exchange to Supabase", exc, level=logging.WARNING)

    return response


@router.get("/paper/{paper_id}", response_model=NormalizedPaper)
async def get_paper_details(
    paper_id: str = Path(..., description="Unique paper ID (e.g. openalex:W..., arxiv:1706.03762, pubmed:33378609)"),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("search")),
):
    """
    Retrieves full scholarly metadata for a specific paper.
    """
    clean_id = paper_id.strip()
    try:
        if clean_id.startswith("openalex:"):
            openalex_id = clean_id.replace("openalex:", "")
            paper = await aggregator.openalex.get_by_id(openalex_id)
            if paper:
                return paper
        elif clean_id.startswith("crossref:") or clean_id.startswith("doi:"):
            doi = clean_id.replace("crossref:", "").replace("doi:", "")
            paper = await crossref_client.get_by_doi(doi)
            if paper:
                return paper
        elif clean_id.startswith("semanticscholar:"):
            s2_id = clean_id.replace("semanticscholar:", "")
            paper = await aggregator.semantic_scholar.get_by_id(s2_id)
            if paper:
                return paper
    except Exception as exc:
        log_sanitized_error(logger, "Paper detail lookup failed", exc, level=logging.WARNING)
        raise HTTPException(status_code=502, detail="Unable to retrieve paper metadata from provider.")

    raise HTTPException(status_code=404, detail=f"Paper with ID '{clean_id}' not found.")


@router.get("/verify-doi")
async def verify_doi_authenticity(
    doi: str = Query(..., description="Digital Object Identifier (DOI) to verify"),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("verify")),
) -> Dict[str, Any]:
    """
    Anti-Hallucination Gate:
    Verifies a DOI directly against the official Crossref registry.
    """
    if not doi.strip():
        raise HTTPException(status_code=400, detail="DOI parameter cannot be empty.")
    try:
        return await crossref_client.verify_doi(doi)
    except Exception as exc:
        log_sanitized_error(logger, "DOI verification endpoint error", exc, level=logging.WARNING)
        raise HTTPException(status_code=502, detail="DOI verification service is temporarily unavailable.")


@router.get("/sources", response_model=List[SourceInfo])
async def list_academic_sources():
    """
    Returns available scholarly data sources and their real-time status.
    """
    return aggregator.get_available_sources()
