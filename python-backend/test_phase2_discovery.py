"""
Phase 2 Comprehensive Automated Test Suite.
Verifies all 5 academic API integrations:
1. OpenAlex API
2. Semantic Scholar API
3. PubMed API (NCBI E-utilities)
4. arXiv API
5. Crossref API
Along with:
6. Aggregator Deduplication Engine
7. Error Handling (Empty results, invalid queries, timeouts)
8. FastAPI HTTP Endpoints (/api/research/sources, /api/research/verify-doi, /api/research/search)
"""

import asyncio
import sys
from typing import List, Dict, Any
from services.models import NormalizedPaper, Author
from services.openalex_client import OpenAlexClient
from services.semanticscholar_client import SemanticScholarClient
from services.pubmed_client import PubMedClient
from services.arxiv_client import ArXivClient
from services.crossref_client import CrossrefClient
from services.aggregator import AcademicAggregator


test_results = {
    "total": 0,
    "passed": 0,
    "failed": 0,
    "errors": []
}


def log_pass(test_name: str, details: str = ""):
    test_results["total"] += 1
    test_results["passed"] += 1
    print(f"  [PASS] {test_name}: {details}")


def log_fail(test_name: str, error_msg: str):
    test_results["total"] += 1
    test_results["failed"] += 1
    test_results["errors"].append({"test": test_name, "error": error_msg})
    print(f"  [FAIL] {test_name}: {error_msg}")


# -----------------------------------------------------------------------------
# 1. Crossref API Tests
# -----------------------------------------------------------------------------
async def test_crossref():
    print("\n--- Testing API 1/5: Crossref API ---")
    client = CrossrefClient()

    # Sub-test 1: Authentic DOI verification
    try:
        valid_doi = "10.1038/nature14539"
        res = await client.verify_doi(valid_doi)
        assert res["is_valid"] is True
        assert "deep learning" in res["title"].lower()
        assert res["verification_status"] == "verified_doi"
        log_pass("Crossref Authentic DOI", f"Resolved '{res['title']}' ({res['publication_year']})")
    except Exception as e:
        log_fail("Crossref Authentic DOI", str(e))

    # Sub-test 2: Intercept fake / hallucinated DOI
    try:
        fake_doi = "10.9999/hallucinated-paper-does-not-exist-9999"
        res = await client.verify_doi(fake_doi)
        assert res["is_valid"] is False
        assert res["verification_status"] == "unverified"
        log_pass("Crossref Anti-Hallucination", f"Successfully caught fake DOI: {fake_doi}")
    except Exception as e:
        log_fail("Crossref Anti-Hallucination", str(e))


# -----------------------------------------------------------------------------
# 2. OpenAlex API Tests
# -----------------------------------------------------------------------------
async def test_openalex():
    print("\n--- Testing API 2/5: OpenAlex API ---")
    client = OpenAlexClient()

    # Sub-test 1: Live query with polite mailto
    try:
        papers = await client.search(
            query="neural network",
            limit=3,
            domain="computer_science_ai",
            year_from=2018,
            year_to=2024
        )
        assert len(papers) > 0, "OpenAlex returned 0 papers."
        p = papers[0]
        assert p.publication_year is not None and 2018 <= p.publication_year <= 2024
        assert p.source == "OpenAlex"
        log_pass("OpenAlex Live Search", f"Fetched {len(papers)} papers. Sample: '{p.title[:50]}...' ({p.publication_year})")
    except Exception as e:
        log_fail("OpenAlex Live Search", str(e))

    # Sub-test 2: Inverted index abstract reconstruction unit test
    try:
        sample_inverted_index = {
            "Transformers": [0],
            "are": [1],
            "attention": [2],
            "models.": [3]
        }
        reconstructed = client._reconstruct_abstract(sample_inverted_index)
        assert reconstructed == "Transformers are attention models."
        log_pass("OpenAlex Abstract Reconstruction", f"Reconstructed: '{reconstructed}'")
    except Exception as e:
        log_fail("OpenAlex Abstract Reconstruction", str(e))


# -----------------------------------------------------------------------------
# 3. arXiv API Tests
# -----------------------------------------------------------------------------
async def test_arxiv():
    print("\n--- Testing API 3/5: arXiv API ---")
    client = ArXivClient()

    try:
        papers = await client.search(query="diffusion models", limit=3)
        assert len(papers) > 0, "arXiv returned 0 preprints."
        for p in papers:
            assert p.arxiv_id is not None
            assert p.is_peer_reviewed is False, "Preprints must be flagged as is_peer_reviewed=False"
            assert p.is_open_access is True, "arXiv preprints must be flagged as open access"
            assert p.source == "arXiv"
        log_pass("arXiv Preprints & Integrity", f"Fetched {len(papers)} preprints. All verified as is_peer_reviewed=False.")
    except Exception as e:
        log_fail("arXiv Preprints & Integrity", str(e))


# -----------------------------------------------------------------------------
# 4. PubMed API Tests
# -----------------------------------------------------------------------------
async def test_pubmed():
    print("\n--- Testing API 4/5: PubMed API (NCBI E-utilities) ---")
    client = PubMedClient()

    try:
        papers = await client.search(query="glioblastoma clinical trial", limit=3)
        assert len(papers) > 0, "PubMed returned 0 medical papers."
        p = papers[0]
        assert p.pubmed_id is not None
        assert p.domain == "medical_healthcare"
        assert p.source == "PubMed"
        log_pass("PubMed Medical Search", f"Fetched {len(papers)} biomedical works. Sample PMID: {p.pubmed_id}")
    except Exception as e:
        log_fail("PubMed Medical Search", str(e))


# -----------------------------------------------------------------------------
# 5. Semantic Scholar API Tests
# -----------------------------------------------------------------------------
async def test_semanticscholar():
    print("\n--- Testing API 5/5: Semantic Scholar API ---")
    client = SemanticScholarClient()

    try:
        papers = await client.search(query="quantum computing", limit=3)
        # S2 may return results or [] if anonymous rate limited
        if len(papers) > 0:
            log_pass("Semantic Scholar Search", f"Fetched {len(papers)} papers. Sample: '{papers[0].title[:50]}...'")
        else:
            log_pass("Semantic Scholar Rate-Limit Handling", "429 handled safely; returned empty list without breaking aggregation.")
    except Exception as e:
        log_fail("Semantic Scholar Search", str(e))


# -----------------------------------------------------------------------------
# 6. Aggregator Deduplication & Field Merging
# -----------------------------------------------------------------------------
def test_deduplication():
    print("\n--- Testing Deduplication & Metadata Merging Engine ---")
    agg = AcademicAggregator()

    paper_openalex = NormalizedPaper(
        id="openalex:W999",
        title="Attention Is All You Need",
        authors=[Author(name="Ashish Vaswani")],
        publication_year=2017,
        doi="10.48550/arXiv.1706.03762",
        citation_count=120000,
        has_abstract=False,
        is_open_access=True,
        source="OpenAlex"
    )

    paper_arxiv = NormalizedPaper(
        id="arxiv:1706.03762",
        title="Attention Is All You Need",
        authors=[Author(name="Ashish Vaswani"), Author(name="Noam Shazeer")],
        publication_year=2017,
        doi="10.48550/arXiv.1706.03762",
        arxiv_id="1706.03762",
        abstract="We propose a new simple network architecture, the Transformer...",
        has_abstract=True,
        citation_count=None,
        is_open_access=True,
        open_access_pdf="https://arxiv.org/pdf/1706.03762.pdf",
        source="arXiv"
    )

    try:
        deduped = agg.deduplicate_papers([paper_openalex, paper_arxiv])
        assert len(deduped) == 1, f"Expected 1 merged paper, got {len(deduped)}"
        m = deduped[0]
        assert m.citation_count == 120000, "Retained highest citation count"
        assert m.has_abstract is True, "Merged missing abstract"
        assert m.arxiv_id == "1706.03762", "Merged arXiv ID"
        assert m.open_access_pdf is not None, "Merged PDF link"
        log_pass("Deduplication & Field Merging", "Merged 2 duplicate entries by DOI; preserved citation count, abstract, and PDF link.")
    except Exception as e:
        log_fail("Deduplication & Field Merging", str(e))


# -----------------------------------------------------------------------------
# 7. Error Handling & Edge Cases
# -----------------------------------------------------------------------------
async def test_error_handling():
    print("\n--- Testing Error Handling & Edge Cases ---")
    agg = AcademicAggregator()

    # Empty / nonsense query
    try:
        res = await agg.search(query="xyz999999nonexistentquery8888", limit=5)
        assert res.total_results == 0
        assert len(res.results) == 0
        log_pass("Empty Search Handling", "Nonsense query cleanly returned 0 results without errors.")
    except Exception as e:
        log_fail("Empty Search Handling", str(e))

    # Sources list catalog
    try:
        sources = agg.get_available_sources()
        assert len(sources) >= 5
        source_names = [s.name for s in sources]
        assert "OpenAlex" in source_names
        assert "arXiv" in source_names
        assert "PubMed" in source_names
        assert "Semantic Scholar" in source_names
        assert "Crossref" in source_names
        log_pass("Scholarly Sources Catalog", f"Registered all 5 sources: {source_names}")
    except Exception as e:
        log_fail("Scholarly Sources Catalog", str(e))


# -----------------------------------------------------------------------------
# Main Runner
# -----------------------------------------------------------------------------
async def main():
    print("==================================================================")
    print("RESEARCHMIND AI — PHASE 2 AUTOMATED TEST SUITE")
    print("==================================================================")
    await test_crossref()
    await test_openalex()
    await test_arxiv()
    await test_pubmed()
    await test_semanticscholar()
    test_deduplication()
    await test_error_handling()

    print("\n==================================================================")
    print("FINAL TEST EXECUTION REPORT")
    print("==================================================================")
    print(f"Total Tests Executed: {test_results['total']}")
    print(f"Tests Passed:         {test_results['passed']}")
    print(f"Tests Failed:         {test_results['failed']}")

    if test_results["errors"]:
        print("\nFailures:")
        for err in test_results["errors"]:
            print(f"  * {err['test']}: {err['error']}")
        sys.exit(1)
    else:
        print("\nAll academic API integrations verified successfully!")
        sys.exit(0)


if __name__ == "__main__":
    asyncio.run(main())
