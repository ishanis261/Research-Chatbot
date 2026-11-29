"""
Semantic Scholar API Integration Client for ResearchMind AI.
Connects to the Semantic Scholar Academic Graph with rate-limit resilience,
field normalization, and external identifier mapping.
"""

from typing import List, Dict, Any, Optional
import httpx
import os
from services.models import NormalizedPaper, Author

SEMANTIC_SCHOLAR_BASE_URL = "https://api.semanticscholar.org/graph/v1"
FIELDS = "paperId,title,authors,year,publicationDate,venue,abstract,citationCount,isOpenAccess,openAccessPdf,externalIds,url,fieldsOfStudy"


class SemanticScholarClient:
    def __init__(self, api_key: Optional[str] = None, timeout: float = 8.0):
        self.api_key = api_key or os.getenv("SEMANTIC_SCHOLAR_API_KEY")
        self.timeout = timeout
        self.headers = {
            "User-Agent": "ResearchMindAI/2.0"
        }
        if self.api_key:
            self.headers["x-api-key"] = self.api_key

    async def search(
        self,
        query: str,
        limit: int = 10,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None
    ) -> List[NormalizedPaper]:
        """
        Searches Semantic Scholar with rate-limit and error resilience.
        """
        params: Dict[str, Any] = {
            "query": query.strip(),
            "limit": min(max(1, limit), 25),
            "fields": FIELDS
        }

        # Year filter
        if year_from and year_to:
            params["year"] = f"{year_from}-{year_to}"
        elif year_from:
            params["year"] = f"{year_from}-"
        elif year_to:
            params["year"] = f"-{year_to}"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                resp = await client.get(f"{SEMANTIC_SCHOLAR_BASE_URL}/paper/search", params=params)
                
                # Handle rate limiting gracefully
                if resp.status_code == 429:
                    # Rate limited: Return empty rather than failing the multi-source aggregation
                    return []
                
                if resp.status_code != 200:
                    return []

                data = resp.json()
                papers: List[NormalizedPaper] = []
                for item in data.get("data", []):
                    norm = self._normalize_paper(item)
                    if norm:
                        papers.append(norm)

                return papers
        except (httpx.TimeoutException, httpx.RequestError):
            # Graceful timeout/network failure
            return []

    async def get_by_id(self, paper_id: str) -> Optional[NormalizedPaper]:
        """Fetches paper by Semantic Scholar paperId, DOI, or arXiv ID."""
        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                resp = await client.get(
                    f"{SEMANTIC_SCHOLAR_BASE_URL}/paper/{paper_id}",
                    params={"fields": FIELDS}
                )
                if resp.status_code == 200:
                    return self._normalize_paper(resp.json())
                return None
        except (httpx.TimeoutException, httpx.RequestError):
            return None

    def _normalize_paper(self, item: Dict[str, Any]) -> Optional[NormalizedPaper]:
        title = (item.get("title") or "").strip()
        if not title:
            return None

        paper_id = item.get("paperId") or f"s2:{title[:30]}"
        external_ids = item.get("externalIds") or {}
        doi = external_ids.get("DOI")
        arxiv_id = external_ids.get("ArXiv")
        pubmed_id = external_ids.get("PubMed")

        # Authors
        authors: List[Author] = []
        for a in item.get("authors", []):
            name = a.get("name")
            if name:
                authors.append(Author(name=name))

        # Open access PDF
        oa_pdf = None
        oa_obj = item.get("openAccessPdf")
        if oa_obj and isinstance(oa_obj, dict):
            oa_pdf = oa_obj.get("url")

        abstract = item.get("abstract")

        return NormalizedPaper(
            id=f"semanticscholar:{paper_id}",
            title=title,
            authors=authors,
            publication_year=item.get("year"),
            publication_date=item.get("publicationDate"),
            journal=item.get("venue"),
            doi=doi,
            arxiv_id=arxiv_id,
            pubmed_id=pubmed_id,
            abstract=abstract,
            has_abstract=abstract is not None and len(abstract) > 0,
            citation_count=item.get("citationCount"),
            is_open_access=item.get("isOpenAccess", False),
            open_access_pdf=oa_pdf,
            source="Semantic Scholar",
            verification_status="verified_doi" if doi else "unverified",
            url=item.get("url") or (f"https://doi.org/{doi}" if doi else None)
        )
