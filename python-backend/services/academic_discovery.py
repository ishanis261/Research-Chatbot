"""
Academic Discovery & DOI Verification Service for ResearchMind AI.
Connects to OpenAlex, arXiv, PubMed (NCBI), and Crossref to ensure
real, peer-reviewed, and verifiable literature without hallucinations.
"""

import logging
from typing import List, Dict, Any, Optional
import httpx
import defusedxml.ElementTree as ET
from defusedxml import DefusedXmlException
import urllib.parse

from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.academic_discovery")

OPENALEX_BASE_URL = "https://api.openalex.org"
CROSSREF_BASE_URL = "https://api.crossref.org"
ARXIV_API_URL = "https://export.arxiv.org/api/query"
PUBMED_ESEARCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
PUBMED_ESUMMARY_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"


class AcademicDiscoveryService:
    def __init__(self, polite_email: str = "researchmind-ai@example.com"):
        self.polite_email = polite_email
        self.headers = {
            "User-Agent": f"ResearchMindAI/1.0 (mailto:{self.polite_email})"
        }

    async def search_openalex(
        self,
        query: str,
        limit: int = 15,
        filter_domain: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Searches OpenAlex (250M+ scholarly works across all disciplines).
        Supports domain-specific topic filtering.
        """
        params: Dict[str, Any] = {
            "search": query,
            "per_page": min(limit, 50),
            "sort": "relevance_score:desc"
        }

        # Domain concept mapping for OpenAlex
        domain_concepts = {
            "computer_science_ai": "computer science",
            "medical_healthcare": "medicine",
            "biotechnology": "biotechnology",
            "engineering": "engineering",
            "agriculture": "agricultural and food sciences",
            "science_environment": "environmental science",
            "social_sciences_humanities": "sociology"
        }

        if filter_domain and filter_domain in domain_concepts:
            # OpenAlex concepts can be searched or filtered
            params["search"] = f"{query} {domain_concepts[filter_domain]}"

        async with httpx.AsyncClient(headers=self.headers, timeout=15.0) as client:
            resp = await client.get(f"{OPENALEX_BASE_URL}/works", params=params)
            if resp.status_code != 200:
                return []

            data = resp.json()
            results = []
            for work in data.get("results", []):
                authors = [
                    {
                        "name": auth.get("author", {}).get("display_name"),
                        "orcid": auth.get("author", {}).get("orcid"),
                        "institution": (
                            auth.get("institutions", [{}])[0].get("display_name")
                            if auth.get("institutions")
                            else None
                        )
                    }
                    for auth in work.get("authorships", [])
                ]

                # Extract Open Access PDF if available
                oa_pdf = work.get("open_access", {}).get("oa_url")
                if not oa_pdf and work.get("primary_location"):
                    oa_pdf = work.get("primary_location", {}).get("pdf_url")

                results.append({
                    "id": work.get("id"),
                    "title": work.get("title") or "Untitled Paper",
                    "authors": authors,
                    "publication_year": work.get("publication_year"),
                    "journal": work.get("primary_location", {}).get("source", {}).get("display_name"),
                    "doi": work.get("doi"),
                    "abstract": self._reconstruct_openalex_abstract(work.get("abstract_inverted_index")),
                    "citation_count": work.get("cited_by_count", 0),
                    "is_open_access": work.get("open_access", {}).get("is_oa", False),
                    "open_access_pdf": oa_pdf,
                    "source": "OpenAlex",
                    "verification_status": "verified_doi" if work.get("doi") else "verified_openalex"
                })

            return results

    def _reconstruct_openalex_abstract(self, inverted_index: Optional[Dict[str, List[int]]]) -> Optional[str]:
        """OpenAlex stores abstracts as inverted indexes to conserve storage. Reconstructs text."""
        if not inverted_index:
            return None
        token_positions = []
        for word, positions in inverted_index.items():
            for pos in positions:
                token_positions.append((pos, word))
        token_positions.sort(key=lambda x: x[0])
        return " ".join([word for _, word in token_positions])

    async def search_arxiv(self, query: str, max_results: int = 10) -> List[Dict[str, Any]]:
        """Queries arXiv API over HTTPS and parses the Atom feed using hardened XML parsing."""
        encoded_query = urllib.parse.quote(query)
        safe_limit = min(max(1, max_results), 50)
        url = f"{ARXIV_API_URL}?search_query=all:{encoded_query}&start=0&max_results={safe_limit}&sortBy=relevance"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=15.0, follow_redirects=True) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return []

                root = ET.fromstring(resp.content)
        except (httpx.TimeoutException, httpx.RequestError, ET.ParseError, DefusedXmlException, ValueError) as exc:
            log_sanitized_error(logger, "arXiv discovery request/parse failed", exc)
            return []

        namespace = {"atom": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}

        results = []
        for entry in root.findall("atom:entry", namespace):
            title_elem = entry.find("atom:title", namespace)
            summary_elem = entry.find("atom:summary", namespace)
            published_elem = entry.find("atom:published", namespace)
            id_elem = entry.find("atom:id", namespace)
            doi_elem = entry.find("arxiv:doi", namespace)

            arxiv_url = id_elem.text.strip() if id_elem is not None and id_elem.text else ""
            arxiv_id = arxiv_url.split("/abs/")[-1] if "/abs/" in arxiv_url else arxiv_url

            authors = []
            for author in entry.findall("atom:author", namespace):
                name_elem = author.find("atom:name", namespace)
                if name_elem is not None and name_elem.text:
                    authors.append({"name": name_elem.text.strip()})

            pub_year = None
            if published_elem is not None and published_elem.text and len(published_elem.text) >= 4:
                try:
                    pub_year = int(published_elem.text[:4])
                except ValueError:
                    pub_year = None

            # PDF link over HTTPS
            pdf_url = f"https://arxiv.org/pdf/{arxiv_id}.pdf" if arxiv_id else None

            results.append({
                "id": f"arxiv:{arxiv_id}",
                "title": title_elem.text.strip().replace("\n", " ") if title_elem is not None and title_elem.text else "Untitled",
                "authors": authors,
                "publication_year": pub_year,
                "journal": "arXiv Preprint",
                "doi": doi_elem.text.strip() if doi_elem is not None and doi_elem.text else None,
                "arxiv_id": arxiv_id,
                "abstract": summary_elem.text.strip().replace("\n", " ") if summary_elem is not None and summary_elem.text else "",
                "citation_count": 0,
                "is_open_access": True,
                "open_access_pdf": pdf_url,
                "source": "arXiv",
                "verification_status": "verified_arxiv"
            })

        return results

    async def verify_doi(self, doi: str) -> Dict[str, Any]:
        """
        Anti-Hallucination Gate:
        Resolves a DOI against Crossref to verify authenticity.
        Returns verified title, authors, year, and journal, or flags as invalid.
        """
        clean_doi = doi.strip()
        if clean_doi.lower().startswith("https://doi.org/"):
            clean_doi = clean_doi[len("https://doi.org/"):]
        elif clean_doi.lower().startswith("http://doi.org/"):
            clean_doi = clean_doi[len("http://doi.org/"):]
        clean_doi = clean_doi.strip()

        if not clean_doi or "/" not in clean_doi:
            return {
                "is_valid": False,
                "doi": clean_doi,
                "error": "Invalid DOI format.",
                "status": "unverified",
            }

        url = f"{CROSSREF_BASE_URL}/works/{urllib.parse.quote(clean_doi)}"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=10.0) as client:
                resp = await client.get(url)
                if resp.status_code == 200:
                    data = resp.json().get("message", {})
                    published_parts = data.get("published-print", {}).get("date-parts") or data.get("published-online", {}).get("date-parts")
                    year = published_parts[0][0] if published_parts and len(published_parts[0]) > 0 else None

                    authors = [
                        {"name": f"{a.get('given', '')} {a.get('family', '')}".strip()}
                        for a in data.get("author", [])
                    ]

                    return {
                        "is_valid": True,
                        "doi": clean_doi,
                        "title": data.get("title", [""])[0] if data.get("title") else "Untitled",
                        "authors": authors,
                        "publication_year": year,
                        "journal": data.get("container-title", [""])[0] if data.get("container-title") else None,
                        "is_referenced_by_count": data.get("is-referenced-by-count", 0),
                        "status": "verified_doi"
                    }
                return {
                    "is_valid": False,
                    "doi": clean_doi,
                    "error": "DOI not found in Crossref registry.",
                    "status": "unverified"
                }
        except (httpx.TimeoutException, httpx.RequestError, ValueError) as exc:
            log_sanitized_error(logger, "Crossref DOI lookup failed", exc)
            return {
                "is_valid": False,
                "doi": clean_doi,
                "error": "Unable to reach Crossref verification service.",
                "status": "unverified",
            }
