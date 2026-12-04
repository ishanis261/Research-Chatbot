"""
Crossref API Integration Client for ResearchMind AI.
Official DOI registration agency for scholarly publications.
Provides authentic DOI validation, publisher verification, and citation counts.
"""

from typing import Dict, Any, Optional, List
import logging
import httpx
import re
import urllib.parse
from services.models import NormalizedPaper, Author
from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.crossref")

CROSSREF_BASE_URL = "https://api.crossref.org"
VALID_DOI_RE = re.compile(r"^10\.\d{4,9}/[^\s<>\"']+$")


class CrossrefClient:
    def __init__(self, polite_email: str = "researchmind-ai@example.com", timeout: float = 10.0):
        self.polite_email = polite_email
        self.timeout = timeout
        self.headers = {
            "User-Agent": f"ResearchMindAI/2.0 (mailto:{self.polite_email})"
        }

    def clean_doi(self, raw_doi: str) -> str:
        """Strips URL prefixes to produce standard clean DOI."""
        clean = raw_doi.strip()
        for prefix in ("https://doi.org/", "http://doi.org/", "doi:"):
            if clean.lower().startswith(prefix):
                clean = clean[len(prefix):]
        return clean.strip()

    async def verify_doi(self, raw_doi: str) -> Dict[str, Any]:
        """
        Anti-Hallucination Gate:
        Resolves a DOI against Crossref's registry. Returns authentic metadata
        or explicitly marks the DOI as invalid/unverified.
        """
        doi = self.clean_doi(raw_doi)
        if not doi or not VALID_DOI_RE.match(doi) or ".." in doi:
            return {
                "is_valid": False,
                "doi": doi,
                "error": "Invalid DOI format.",
                "verification_status": "unverified"
            }

        url = f"{CROSSREF_BASE_URL}/works/{urllib.parse.quote(doi, safe='/')}"
        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                resp = await client.get(url)
                if resp.status_code == 200:
                    data = resp.json().get("message", {})
                    
                    # Publication year
                    pub_parts = (
                        data.get("published-print", {}).get("date-parts") or
                        data.get("published-online", {}).get("date-parts") or
                        data.get("issued", {}).get("date-parts")
                    )
                    year = pub_parts[0][0] if pub_parts and len(pub_parts[0]) > 0 else None

                    # Authors
                    authors = []
                    for a in data.get("author", []):
                        given = a.get("given", "").strip()
                        family = a.get("family", "").strip()
                        name = f"{given} {family}".strip() if given or family else a.get("name", "")
                        if name:
                            authors.append({"name": name, "orcid": a.get("ORCID")})

                    title_list = data.get("title", [])
                    title = title_list[0] if title_list else "Untitled"

                    container_list = data.get("container-title", [])
                    journal = container_list[0] if container_list else None

                    return {
                        "is_valid": True,
                        "doi": doi,
                        "title": title,
                        "authors": authors,
                        "publication_year": year,
                        "journal": journal,
                        "publisher": data.get("publisher"),
                        "citation_count": data.get("is-referenced-by-count", 0),
                        "type": data.get("type"),
                        "is_peer_reviewed": True if data.get("type") in ("journal-article", "proceedings-article", "book-chapter") else None,
                        "verification_status": "verified_doi"
                    }
                elif resp.status_code == 404:
                    return {
                        "is_valid": False,
                        "doi": doi,
                        "error": "DOI not found in Crossref registry. Source could be fabricated or misformatted.",
                        "verification_status": "unverified"
                    }
                else:
                    return {
                        "is_valid": False,
                        "doi": doi,
                        "error": f"Crossref service returned status {resp.status_code}.",
                        "verification_status": "unverified"
                    }
        except httpx.TimeoutException as exc:
            log_sanitized_error(logger, "Crossref verification request timed out", exc)
            return {
                "is_valid": False,
                "doi": doi,
                "error": "Connection to Crossref timed out.",
                "verification_status": "unverified"
            }
        except httpx.RequestError as exc:
            log_sanitized_error(logger, "Crossref verification request error", exc)
            return {
                "is_valid": False,
                "doi": doi,
                "error": "Unable to reach Crossref verification service.",
                "verification_status": "unverified"
            }

    async def get_by_doi(self, raw_doi: str) -> Optional[NormalizedPaper]:
        """Resolves a DOI and converts it into a NormalizedPaper model."""
        res = await self.verify_doi(raw_doi)
        if not res.get("is_valid"):
            return None

        authors = [Author(name=a["name"], orcid=a.get("orcid")) for a in res.get("authors", [])]
        doi = res["doi"]

        return NormalizedPaper(
            id=f"crossref:{doi}",
            title=res.get("title", "Untitled"),
            authors=authors,
            publication_year=res.get("publication_year"),
            journal=res.get("journal"),
            publisher=res.get("publisher"),
            doi=doi,
            citation_count=res.get("citation_count"),
            source="Crossref",
            is_peer_reviewed=res.get("is_peer_reviewed"),
            verification_status="verified_doi",
            url=f"https://doi.org/{doi}"
        )
