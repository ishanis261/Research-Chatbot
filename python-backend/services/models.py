"""
Data models for ResearchMind AI Academic Ingestion Engine.
Enforces strict schema normalization, honest metadata handling,
and explicit academic integrity flags.
"""

from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class Author(BaseModel):
    name: str
    affiliation: Optional[str] = None
    orcid: Optional[str] = None


class NormalizedPaper(BaseModel):
    id: str = Field(..., description="Unique paper identifier, typically prefixed by source or DOI")
    title: str = Field(..., description="Full paper title")
    authors: List[Author] = Field(default_factory=list, description="List of paper authors")
    publication_year: Optional[int] = Field(None, description="Year of publication")
    publication_date: Optional[str] = Field(None, description="Full ISO or human publication date")
    journal: Optional[str] = Field(None, description="Journal, conference, or proceeding name")
    publisher: Optional[str] = Field(None, description="Academic publishing house")
    doi: Optional[str] = Field(None, description="Digital Object Identifier (cleaned, without URL prefix)")
    arxiv_id: Optional[str] = Field(None, description="arXiv preprint identifier (e.g. 1706.03762)")
    pubmed_id: Optional[str] = Field(None, description="NCBI PubMed PMID")
    openalex_id: Optional[str] = Field(None, description="OpenAlex Work ID")
    abstract: Optional[str] = Field(None, description="Paper abstract text, or None if unavailable")
    has_abstract: bool = Field(False, description="Whether full abstract was returned by the scholarly source")
    citation_count: Optional[int] = Field(None, description="Verified citation count, or None if not reported (NEVER fake)")
    is_open_access: bool = Field(False, description="Whether paper is Open Access")
    open_access_pdf: Optional[str] = Field(None, description="Direct URL to Open Access PDF")
    source: str = Field(..., description="Authoritative source: OpenAlex, Semantic Scholar, PubMed, arXiv, Crossref, UploadedDoc")
    domain: Optional[str] = Field(None, description="Research discipline identifier")
    is_peer_reviewed: Optional[bool] = Field(
        None, 
        description="True for peer-reviewed journal/conference publications; False for preprints; None if unverified"
    )
    verification_status: str = Field(
        "unverified", 
        description="Integrity status: verified_doi, verified_openalex, verified_pubmed, verified_arxiv, verified_chunk, unverified"
    )
    url: Optional[str] = Field(None, description="Primary landing page or canonical link")


class SearchResponse(BaseModel):
    query: str
    domain: Optional[str] = None
    total_results: int
    page: int
    limit: int
    sources_contacted: List[str]
    source_errors: Dict[str, str] = Field(default_factory=dict)
    results: List[NormalizedPaper]


class SourceInfo(BaseModel):
    name: str
    code: str
    description: str
    rate_limit: str
    domains: List[str]
    is_online: bool


class ChatCitation(BaseModel):
    id: str
    doi: Optional[str] = None
    source_title: str
    authors: Optional[str] = None
    year: Optional[int] = None
    page_number: Optional[int] = None
    section_name: Optional[str] = None
    exact_quote: Optional[str] = None
    verification_status: str = "verified_doi"


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    domain: Optional[str] = Field("computer_science_ai", max_length=64)
    document_id: Optional[str] = Field(None, max_length=128)
    project_id: Optional[str] = Field(None, max_length=128)
    workspace_id: Optional[str] = Field(None, max_length=128)
    workspace_title: Optional[str] = Field(None, max_length=200)
    session_id: Optional[str] = Field(None, max_length=128)
    is_retry: bool = False
    history: Optional[List[Dict[str, str]]] = Field(default_factory=list, max_length=50)


class ChatResponse(BaseModel):
    reply: str
    papers: List[NormalizedPaper] = Field(default_factory=list)
    citations: List[ChatCitation] = Field(default_factory=list)
    sources: List[Dict[str, Any]] = Field(default_factory=list)
    followups: List[str] = Field(default_factory=list)
    has_medical_content: bool = False
    is_suggestion: bool = False
    retrieval_mode: Optional[str] = None
    model_used: Optional[str] = None
    finish_reason: Optional[str] = None
    is_complete: bool = True
    continuation_count: int = 0
    filters_detected: Dict[str, Any] = Field(default_factory=dict)
