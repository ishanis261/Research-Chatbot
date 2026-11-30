"""
Multi-Source Academic Aggregator & Deduplication Engine for ResearchMind AI.
Dispatches concurrent queries to OpenAlex, Semantic Scholar, PubMed, and arXiv,
deduplicates results by DOI and fuzzy title, merges metadata, and enforces
strict academic integrity.
"""

import asyncio
import logging
import re
from typing import List, Dict, Any, Optional, Set
from services.models import NormalizedPaper, SearchResponse, SourceInfo
from services.openalex_client import OpenAlexClient
from services.semanticscholar_client import SemanticScholarClient
from services.pubmed_client import PubMedClient
from services.arxiv_client import ArXivClient
from services.crossref_client import CrossrefClient
from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.aggregator")


class AcademicAggregator:
    def __init__(self):
        self.openalex = OpenAlexClient()
        self.semantic_scholar = SemanticScholarClient()
        self.pubmed = PubMedClient()
        self.arxiv = ArXivClient()
        self.crossref = CrossrefClient()

    def get_available_sources(self) -> List[SourceInfo]:
        """Returns catalog of supported academic data providers."""
        return [
            SourceInfo(
                name="OpenAlex",
                code="openalex",
                description="250M+ scholarly works across all disciplines. Global open academic graph.",
                rate_limit="10 req/s with polite mail identification",
                domains=["All Disciplines"],
                is_online=True
            ),
            SourceInfo(
                name="arXiv",
                code="arxiv",
                description="Open-access repository for preprints in CS, physics, math, and quantitative biology.",
                rate_limit="Respects 3s backoff interval",
                domains=["Computer Science & AI", "Engineering", "Science & Environment"],
                is_online=True
            ),
            SourceInfo(
                name="PubMed",
                code="pubmed",
                description="MEDLINE database of biomedical and life sciences research (NCBI).",
                rate_limit="3 req/s free, 10 req/s with key",
                domains=["Medical & Healthcare", "Biotechnology", "Agriculture"],
                is_online=True
            ),
            SourceInfo(
                name="Semantic Scholar",
                code="semanticscholar",
                description="AI-powered research tool developed by the Allen Institute for AI.",
                rate_limit="1 req/s free endpoint with backoff",
                domains=["All Disciplines"],
                is_online=True
            ),
            SourceInfo(
                name="Crossref",
                code="crossref",
                description="Official DOI registration agency for verified scholarly metadata.",
                rate_limit="50 req/s polite pool",
                domains=["All Disciplines"],
                is_online=True
            )
        ]

    async def search(
        self,
        query: str,
        domain: Optional[str] = None,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None,
        source: str = "all",
        open_access_only: bool = False,
        page: int = 1,
        limit: int = 15,
        sort_by: str = "relevance"
    ) -> SearchResponse:
        """
        Dispatches concurrent queries across scholarly sources, deduplicates,
        and returns a unified SearchResponse.
        """
        sources_to_query: List[str] = []
        if source == "all":
            # Select sources intelligently based on domain
            sources_to_query.append("openalex")
            if domain in ("medical_healthcare", "biotechnology", None):
                sources_to_query.append("pubmed")
            if domain in ("computer_science_ai", "engineering", "science_environment", None):
                sources_to_query.append("arxiv")
            sources_to_query.append("semanticscholar")
        else:
            sources_to_query.append(source.lower())

        tasks = []
        source_order = []

        if "openalex" in sources_to_query:
            source_order.append("OpenAlex")
            tasks.append(self.openalex.search(
                query=query,
                limit=limit,
                domain=domain,
                year_from=year_from,
                year_to=year_to,
                open_access_only=open_access_only
            ))

        if "arxiv" in sources_to_query:
            source_order.append("arXiv")
            tasks.append(self.arxiv.search(
                query=query,
                limit=limit,
                year_from=year_from,
                year_to=year_to
            ))

        if "pubmed" in sources_to_query:
            source_order.append("PubMed")
            tasks.append(self.pubmed.search(
                query=query,
                limit=limit,
                year_from=year_from,
                year_to=year_to
            ))

        if "semanticscholar" in sources_to_query:
            source_order.append("Semantic Scholar")
            tasks.append(self.semantic_scholar.search(
                query=query,
                limit=limit,
                year_from=year_from,
                year_to=year_to
            ))

        # Execute concurrently with error isolation
        results = await asyncio.gather(*tasks, return_exceptions=True)

        all_papers: List[NormalizedPaper] = []
        sources_contacted: List[str] = []
        source_errors: Dict[str, str] = {}

        for src_name, res in zip(source_order, results):
            sources_contacted.append(src_name)
            if isinstance(res, Exception):
                log_sanitized_error(logger, f"Provider search failure in {src_name}", res)
                source_errors[src_name] = (
                    "Request timed out."
                    if isinstance(res, TimeoutError)
                    else "Provider temporarily unavailable."
                )
            elif isinstance(res, list):
                all_papers.extend(res)

        # Deduplicate results
        deduped_papers = self.deduplicate_papers(all_papers)

        # Filter Open Access if requested
        if open_access_only:
            deduped_papers = [p for p in deduped_papers if p.is_open_access]

        # Sort results
        if sort_by == "citations":
            deduped_papers.sort(key=lambda p: (p.citation_count or 0), reverse=True)
        elif sort_by == "year":
            deduped_papers.sort(key=lambda p: (p.publication_year or 0), reverse=True)

        # Paginate
        total_results = len(deduped_papers)
        start_idx = (page - 1) * limit
        end_idx = start_idx + limit
        paginated_papers = deduped_papers[start_idx:end_idx]

        return SearchResponse(
            query=query,
            domain=domain,
            total_results=total_results,
            page=page,
            limit=limit,
            sources_contacted=sources_contacted,
            source_errors=source_errors,
            results=paginated_papers
        )

    def deduplicate_papers(self, papers: List[NormalizedPaper]) -> List[NormalizedPaper]:
        """
        Deduplicates papers by DOI and normalized title.
        When duplicates are encountered, merges metadata to preserve maximum fidelity.
        """
        seen_dois: Dict[str, NormalizedPaper] = {}
        seen_titles: Dict[str, NormalizedPaper] = {}
        deduped: List[NormalizedPaper] = []

        for paper in papers:
            # 1. DOI Matching
            norm_doi = self._normalize_doi(paper.doi) if paper.doi else None
            if norm_doi and norm_doi in seen_dois:
                self._merge_paper_metadata(seen_dois[norm_doi], paper)
                continue

            # 2. Title Matching
            norm_title = self._normalize_title(paper.title)
            if norm_title and norm_title in seen_titles:
                self._merge_paper_metadata(seen_titles[norm_title], paper)
                continue

            # Register as new paper
            if norm_doi:
                seen_dois[norm_doi] = paper
            if norm_title:
                seen_titles[norm_title] = paper
            deduped.append(paper)

        return deduped

    def _normalize_doi(self, doi: Optional[str]) -> Optional[str]:
        if not doi:
            return None
        clean = doi.strip().lower()
        for prefix in ("https://doi.org/", "http://doi.org/", "doi:"):
            if clean.startswith(prefix):
                clean = clean[len(prefix):]
        return clean.strip()

    def _normalize_title(self, title: str) -> str:
        """Removes punctuation and whitespace for fuzzy title comparison."""
        cleaned = re.sub(r"[^a-zA-Z0-9]", "", title.lower())
        return cleaned[:80]  # First 80 alphanumeric chars

    def _merge_paper_metadata(self, existing: NormalizedPaper, incoming: NormalizedPaper):
        """Merges missing metadata from incoming into existing paper."""
        # Preserve highest citation count
        if incoming.citation_count is not None:
            if existing.citation_count is None or incoming.citation_count > existing.citation_count:
                existing.citation_count = incoming.citation_count

        # Fill in abstract if missing
        if not existing.has_abstract and incoming.has_abstract:
            existing.abstract = incoming.abstract
            existing.has_abstract = True

        # Fill in DOI or IDs
        if not existing.doi and incoming.doi:
            existing.doi = incoming.doi
            existing.verification_status = "verified_doi"
        if not existing.arxiv_id and incoming.arxiv_id:
            existing.arxiv_id = incoming.arxiv_id
        if not existing.pubmed_id and incoming.pubmed_id:
            existing.pubmed_id = incoming.pubmed_id

        # Preserve Open Access link
        if not existing.is_open_access and incoming.is_open_access:
            existing.is_open_access = True
            existing.open_access_pdf = incoming.open_access_pdf
        elif existing.is_open_access and not existing.open_access_pdf and incoming.open_access_pdf:
            existing.open_access_pdf = incoming.open_access_pdf
