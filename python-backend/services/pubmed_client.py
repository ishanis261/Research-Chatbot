"""
PubMed (NCBI E-utilities) Client for ResearchMind AI.
Searches biomedical, clinical, and healthcare research papers,
retrieving verified PMIDs, DOIs, authors, journals, and abstracts.
"""

from typing import List, Dict, Any, Optional
import httpx
import os
import xml.etree.ElementTree as ET
from services.models import NormalizedPaper, Author

NCBI_BASE_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"


class PubMedClient:
    def __init__(self, api_key: Optional[str] = None, timeout: float = 10.0):
        self.api_key = api_key or os.getenv("NCBI_API_KEY")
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
        Executes an esearch query followed by esummary to fetch verified biomedical papers.
        """
        # Step 1: E-Search for PMIDs
        search_params: Dict[str, Any] = {
            "db": "pubmed",
            "term": query.strip(),
            "retmode": "json",
            "retmax": min(max(1, limit), 25),
            "sort": "pub_date"
        }
        if self.api_key:
            search_params["api_key"] = self.api_key

        if year_from and year_to:
            search_params["mindate"] = f"{year_from}/01/01"
            search_params["maxdate"] = f"{year_to}/12/31"
        elif year_from:
            search_params["mindate"] = f"{year_from}/01/01"
        elif year_to:
            search_params["maxdate"] = f"{year_to}/12/31"

        try:
            async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                search_resp = await client.get(f"{NCBI_BASE_URL}/esearch.fcgi", params=search_params)
                if search_resp.status_code != 200:
                    return []

                search_data = search_resp.json()
                id_list = search_data.get("esearchresult", {}).get("idlist", [])
                if not id_list:
                    return []

                # Step 2: E-Summary for metadata
                summary_params: Dict[str, Any] = {
                    "db": "pubmed",
                    "id": ",".join(id_list),
                    "retmode": "json"
                }
                if self.api_key:
                    summary_params["api_key"] = self.api_key

                summary_resp = await client.get(f"{NCBI_BASE_URL}/esummary.fcgi", params=summary_params)
                if summary_resp.status_code != 200:
                    return []

                summary_data = summary_resp.json()
                result_obj = summary_data.get("result", {})

                papers: List[NormalizedPaper] = []
                for pmid in id_list:
                    pdata = result_obj.get(pmid)
                    if not pdata or not isinstance(pdata, dict):
                        continue

                    title = pdata.get("title", "").strip().rstrip(".")
                    if not title:
                        continue

                    # Authors
                    authors: List[Author] = []
                    for a in pdata.get("authors", []):
                        name = a.get("name")
                        if name:
                            authors.append(Author(name=name))

                    # Extract DOI from articleids
                    doi = None
                    for aid in pdata.get("articleids", []):
                        if aid.get("idtype") == "doi":
                            doi = aid.get("value")
                            break

                    # Publication year
                    pubdate = pdata.get("pubdate", "")
                    year = None
                    if pubdate and len(pubdate) >= 4:
                        try:
                            year = int(pubdate[:4])
                        except ValueError:
                            year = None

                    # Peer-reviewed journal
                    journal = pdata.get("source") or pdata.get("fulljournalname")

                    papers.append(NormalizedPaper(
                        id=f"pubmed:{pmid}",
                        title=title,
                        authors=authors,
                        publication_year=year,
                        publication_date=pubdate,
                        journal=journal,
                        doi=doi,
                        pubmed_id=pmid,
                        abstract=None,  # esummary does not include full abstract body
                        has_abstract=False,
                        citation_count=None,  # PubMed does not report citation counts in esummary; NEVER invent!
                        is_open_access=False,
                        open_access_pdf=None,
                        source="PubMed",
                        domain="medical_healthcare",
                        is_peer_reviewed=True,
                        verification_status="verified_doi" if doi else "verified_pubmed",
                        url=f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"
                    ))

                return papers
        except (httpx.TimeoutException, httpx.RequestError):
            return []
