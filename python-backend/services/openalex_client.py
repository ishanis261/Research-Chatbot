"""
OpenAlex API Integration Client for ResearchMind AI.
Connects to OpenAlex (250M+ scholarly works) with domain and year filtering,
polite pool mailto parameter, retry/backoff on 429, and verified metadata extraction.
"""

import asyncio
from typing import List, Dict, Any, Optional
import httpx
from services.models import NormalizedPaper, Author

OPENALEX_BASE_URL = "https://api.openalex.org"

# Domain to OpenAlex concept mapping
DOMAIN_CONCEPT_MAP = {
    "computer_science_ai": "computer science",
    "medical_healthcare": "medicine",
    "biotechnology": "biotechnology",
    "engineering": "engineering",
    "agriculture": "agricultural and food sciences",
    "science_environment": "environmental science",
    "social_sciences_humanities": "sociology",
}


class OpenAlexClient:
    def __init__(self, polite_email: str = "researchmind-ai@example.com", timeout: float = 12.0):
        self.polite_email = polite_email
        self.timeout = timeout
        self.headers = {
            "User-Agent": f"ResearchMindAI/2.0 (mailto:{self.polite_email})"
        }

    async def search(
        self,
        query: str,
        limit: int = 15,
        domain: Optional[str] = None,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None,
        open_access_only: bool = False
    ) -> List[NormalizedPaper]:
        """
        Searches OpenAlex works with query, domain filter, and date constraints.
        Includes polite pool routing and 429 rate-limit backoff.
        """
        search_terms = query.strip()
        if domain and domain in DOMAIN_CONCEPT_MAP:
            search_terms = f"{search_terms} {DOMAIN_CONCEPT_MAP[domain]}"

        params: Dict[str, Any] = {
            "search": search_terms,
            "per_page": min(max(1, limit), 50),
            "sort": "relevance_score:desc",
            "mailto": self.polite_email  # OpenAlex polite pool parameter
        }

        # Build filter parameter for OpenAlex
        filters = []
        if year_from and year_to:
            filters.append(f"publication_year:{year_from}-{year_to}")
        elif year_from:
            filters.append(f"from_publication_date:{year_from}-01-01")
        elif year_to:
            filters.append(f"to_publication_date:{year_to}-12-31")

        if open_access_only:
            filters.append("is_oa:true")

        if filters:
            params["filter"] = ",".join(filters)

        # Retry loop for rate limits (429)
        max_retries = 2
        for attempt in range(max_retries + 1):
            try:
                async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                    resp = await client.get(f"{OPENALEX_BASE_URL}/works", params=params)
                    
                    if resp.status_code == 429:
                        if attempt < max_retries:
                            retry_after = 2.0
                            try:
                                data = resp.json()
                                retry_after = min(float(data.get("retryAfter", 2)), 5.0)
                            except Exception:
                                pass
                            await asyncio.sleep(retry_after)
                            continue
                        return []

                    if resp.status_code != 200:
                        return []

                    data = resp.json()
                    papers: List[NormalizedPaper] = []
                    for work in data.get("results", []):
                        norm = self._normalize_work(work, domain)
                        if norm:
                            papers.append(norm)

                    return papers
            except (httpx.TimeoutException, httpx.RequestError):
                if attempt < max_retries:
                    await asyncio.sleep(1.0)
                    continue
                return []

        return []

    async def get_by_id(self, openalex_id: str) -> Optional[NormalizedPaper]:
        """Retrieves a single paper by its OpenAlex work ID or DOI."""
        clean_id = openalex_id.strip()
        if not clean_id.startswith("http"):
            clean_id = f"https://openalex.org/{clean_id}"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                resp = await client.get(
                    f"{OPENALEX_BASE_URL}/works/{clean_id}",
                    params={"mailto": self.polite_email}
                )
                if resp.status_code == 200:
                    return self._normalize_work(resp.json())
                return None
        except (httpx.TimeoutException, httpx.RequestError):
            return None

    def _normalize_work(self, work: Dict[str, Any], domain: Optional[str] = None) -> Optional[NormalizedPaper]:
        title = (work.get("title") or "").strip()
        if not title:
            return None

        # Clean DOI
        raw_doi = work.get("doi")
        clean_doi = None
        if raw_doi:
            clean_doi = raw_doi.replace("https://doi.org/", "").replace("http://doi.org/", "").strip()

        # Authors
        authors: List[Author] = []
        for authorship in work.get("authorships", []):
            author_data = authorship.get("author", {})
            name = author_data.get("display_name")
            if name:
                inst_name = None
                insts = authorship.get("institutions", [])
                if insts:
                    inst_name = insts[0].get("display_name")
                authors.append(Author(
                    name=name,
                    affiliation=inst_name,
                    orcid=author_data.get("orcid")
                ))

        # Venue / Journal / Publisher
        location = work.get("primary_location") or {}
        source_obj = location.get("source") or {}
        journal = source_obj.get("display_name")
        publisher = source_obj.get("host_organization_name")

        # Open Access PDF
        oa_obj = work.get("open_access") or {}
        oa_pdf = oa_obj.get("oa_url") or location.get("pdf_url")

        # Reconstruct Abstract from inverted index
        abstract = self._reconstruct_abstract(work.get("abstract_inverted_index"))

        # Citation count
        citation_count = work.get("cited_by_count")

        # Peer review status
        work_type = work.get("type", "")
        is_peer_reviewed = True if work_type in ("article", "review", "book-chapter") else None

        work_id = work.get("id") or f"openalex:{clean_doi or title[:30]}"
        short_id = work_id.split("/")[-1] if "/" in work_id else work_id

        return NormalizedPaper(
            id=f"openalex:{short_id}",
            title=title,
            authors=authors,
            publication_year=work.get("publication_year"),
            publication_date=work.get("publication_date"),
            journal=journal,
            publisher=publisher,
            doi=clean_doi,
            openalex_id=short_id,
            abstract=abstract,
            has_abstract=abstract is not None and len(abstract) > 0,
            citation_count=citation_count,
            is_open_access=oa_obj.get("is_oa", False),
            open_access_pdf=oa_pdf,
            source="OpenAlex",
            domain=domain,
            is_peer_reviewed=is_peer_reviewed,
            verification_status="verified_doi" if clean_doi else "verified_openalex",
            url=work.get("doi") or work.get("id")
        )

    def _reconstruct_abstract(self, inverted_index: Optional[Dict[str, List[int]]]) -> Optional[str]:
        if not inverted_index:
            return None
        positions = []
        for word, idxs in inverted_index.items():
            for idx in idxs:
                positions.append((idx, word))
        if not positions:
            return None
        positions.sort(key=lambda x: x[0])
        return " ".join([word for _, word in positions])
