"""
arXiv API Client for ResearchMind AI.
Searches preprints across Computer Science, Physics, Math, and Quantitative Biology.
Explicitly flags entries as preprints (not peer-reviewed) per academic integrity rules.
"""

from typing import List, Dict, Any, Optional
import httpx
import logging
import urllib.parse
import defusedxml.ElementTree as ET
from defusedxml import DefusedXmlException
from services.models import NormalizedPaper, Author
from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.arxiv")

ARXIV_API_URL = "https://export.arxiv.org/api/query"
ATOM_NS = {"atom": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


class ArXivClient:
    def __init__(self, timeout: float = 15.0):
        self.timeout = timeout
        self.headers = {
            "User-Agent": "ResearchMindAI/2.0 (mailto:researchmind-ai@example.com)"
        }

    async def search(
        self,
        query: str,
        limit: int = 10,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None
    ) -> List[NormalizedPaper]:
        """
        Queries arXiv with search terms and parses the Atom XML feed.
        """
        # Format query for arXiv API
        clean_terms = "+".join(query.strip().split())
        url = f"{ARXIV_API_URL}?search_query=all:{clean_terms}&start=0&max_results={min(max(1, limit), 25)}&sortBy=relevance"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout, follow_redirects=True) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return []

                root = ET.fromstring(resp.content)
                papers: List[NormalizedPaper] = []

                for entry in root.findall("atom:entry", ATOM_NS):
                    title_elem = entry.find("atom:title", ATOM_NS)
                    summary_elem = entry.find("atom:summary", ATOM_NS)
                    published_elem = entry.find("atom:published", ATOM_NS)
                    id_elem = entry.find("atom:id", ATOM_NS)
                    doi_elem = entry.find("arxiv:doi", ATOM_NS)

                    if title_elem is None or not title_elem.text:
                        continue

                    title = title_elem.text.strip().replace("\n", " ")

                    # Parse arXiv ID from URI (e.g. http://arxiv.org/abs/1706.03762v5)
                    raw_id = id_elem.text.strip() if id_elem is not None and id_elem.text else ""
                    arxiv_id = raw_id.split("/abs/")[-1] if "/abs/" in raw_id else raw_id
                    clean_arxiv_id = arxiv_id.split("v")[0] if "v" in arxiv_id else arxiv_id

                    # Authors
                    authors: List[Author] = []
                    for a in entry.findall("atom:author", ATOM_NS):
                        name_elem = a.find("atom:name", ATOM_NS)
                        if name_elem is not None and name_elem.text:
                            authors.append(Author(name=name_elem.text.strip()))

                    # Abstract
                    abstract = None
                    if summary_elem is not None and summary_elem.text:
                        abstract = summary_elem.text.strip().replace("\n", " ")

                    # Publication Year
                    pub_date = published_elem.text.strip() if published_elem is not None and published_elem.text else None
                    year = None
                    if pub_date and len(pub_date) >= 4:
                        try:
                            year = int(pub_date[:4])
                        except ValueError:
                            year = None

                    # Apply year filter if requested
                    if year_from and year and year < year_from:
                        continue
                    if year_to and year and year > year_to:
                        continue

                    doi = doi_elem.text.strip() if doi_elem is not None and doi_elem.text else None
                    pdf_url = f"https://arxiv.org/pdf/{clean_arxiv_id}.pdf" if clean_arxiv_id else None

                    canonical_url = (
                        raw_id.replace("http://arxiv.org/", "https://arxiv.org/", 1)
                        if raw_id
                        else f"https://arxiv.org/abs/{clean_arxiv_id}"
                    )

                    papers.append(NormalizedPaper(
                        id=f"arxiv:{clean_arxiv_id}",
                        title=title,
                        authors=authors,
                        publication_year=year,
                        publication_date=pub_date,
                        journal="arXiv Preprint",
                        doi=doi,
                        arxiv_id=clean_arxiv_id,
                        abstract=abstract,
                        has_abstract=abstract is not None and len(abstract) > 0,
                        citation_count=None,  # arXiv does not track citation counts; never invent!
                        is_open_access=True,  # All arXiv papers are Open Access
                        open_access_pdf=pdf_url,
                        source="arXiv",
                        domain="computer_science_ai",
                        is_peer_reviewed=False,  # Academic integrity: arXiv papers are preprints, not peer-reviewed
                        verification_status="verified_arxiv",
                        url=canonical_url
                    ))

                return papers
        except (httpx.TimeoutException, httpx.RequestError, ET.ParseError, DefusedXmlException) as exc:
            log_sanitized_error(logger, "arXiv search failed or returned unsafe/invalid XML", exc)
            return []
