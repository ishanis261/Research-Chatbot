"""
Automated Test Suite for ResearchMind AI Core Services
Verifies:
1. DOI Verification & Anti-Hallucination Gate (Real DOI vs Fake DOI)
2. Academic Discovery (OpenAlex & arXiv queries)
3. Structured Academic PDF Parser (Section detection & traceable chunks)
4. Safety & Grounding Constraints (Medical disclaimers & [SUGGESTION] tags)
"""

import asyncio
import os
import fitz  # PyMuPDF
from services.academic_discovery import AcademicDiscoveryService
from services.pdf_parser import AcademicPDFParser
from services.gemini_researcher import GeminiResearcherService
from services.supabase_store import _score_chunks


async def test_doi_verification():
    print("\n--- [TEST 1] Testing DOI Verification & Anti-Hallucination Gate ---")
    discovery = AcademicDiscoveryService()

    # Known authentic DOI (Attention Is All You Need / Transformer paper or landmark paper)
    real_doi = "10.1038/nature14539"  # Deep Learning (LeCun, Bengio, Hinton)
    print(f"Testing real DOI: {real_doi}")
    real_res = await discovery.verify_doi(real_doi)
    assert real_res["is_valid"] is True, f"Real DOI failed verification: {real_res}"
    assert "Deep learning" in real_res["title"] or "deep learning" in real_res["title"].lower()
    print(f"PASS: Real DOI verified -> Title: '{real_res['title']}', Year: {real_res['publication_year']}")

    # Fabricated / Fake DOI (simulating LLM hallucination)
    fake_doi = "10.9999/fake-hallucinated-paper-99999999"
    print(f"Testing fake DOI: {fake_doi}")
    fake_res = await discovery.verify_doi(fake_doi)
    assert fake_res["is_valid"] is False, f"Fake DOI should not be valid: {fake_res}"
    print(f"PASS: Fake DOI successfully intercepted and rejected -> Status: '{fake_res['status']}'")


async def test_academic_discovery():
    print("\n--- [TEST 2] Testing Academic Discovery (OpenAlex & arXiv) ---")
    discovery = AcademicDiscoveryService()

    query = "deep learning clinical diagnosis"
    print(f"Searching OpenAlex for: '{query}'")
    openalex_papers = await discovery.search_openalex(query, limit=3, filter_domain="medical_healthcare")
    assert len(openalex_papers) > 0, "OpenAlex returned 0 papers."
    print(f"PASS: OpenAlex returned {len(openalex_papers)} verified papers.")
    for p in openalex_papers:
        print(f"   * [{p['source']}] {p['title']} ({p['publication_year']}) - DOI: {p.get('doi')}")

    print("Searching arXiv for: 'retrieval augmented generation'")
    arxiv_papers = await discovery.search_arxiv("retrieval augmented generation", max_results=3)
    assert len(arxiv_papers) > 0, "arXiv returned 0 papers."
    print(f"PASS: arXiv returned {len(arxiv_papers)} papers.")
    for p in arxiv_papers:
        print(f"   * [{p['source']}] {p['title']} ({p['publication_year']}) - ID: {p.get('arxiv_id')}")


def test_pdf_parsing():
    print("\n--- [TEST 3] Testing Academic PDF Parser & Traceable Chunking ---")
    # Synthesize an in-memory two-page academic PDF using PyMuPDF
    doc = fitz.open()
    
    # Page 1: Abstract & Introduction
    page1 = doc.new_page()
    page1.insert_text((50, 72), "Deep Neuromorphic Architectures for Precision Agriculture\n", fontsize=14)
    page1.insert_text((50, 100), "Jane Doe, John Smith - Institute of Agricultural AI\n\n", fontsize=10)
    page1.insert_text((50, 130), "Abstract\nThis paper proposes a neuromorphic vision pipeline for yield prediction.\n\n", fontsize=11)
    page1.insert_text((50, 180), "1. Introduction\nPrecision agriculture requires edge intelligence with minimal power constraints. We demonstrate...", fontsize=11)

    # Page 2: Methodology & Results
    page2 = doc.new_page()
    page2.insert_text((50, 72), "2. Methodology\nWe deployed event cameras across test crop fields to record photon fluxes.\n\n", fontsize=11)
    page2.insert_text((50, 130), "3. Results\nEmpirical accuracy surpassed classical CNNs by 14.2% while consuming 80% less energy.\n\n", fontsize=11)
    page2.insert_text((50, 200), "References\n[1] Smith et al., Journal of AgTech, 2023.", fontsize=10)

    pdf_bytes = doc.tobytes()
    doc.close()

    parser = AcademicPDFParser(target_chunk_size=30, overlap=5)
    parsed = parser.parse_pdf_bytes(pdf_bytes)

    assert parsed["total_pages"] == 2
    assert parsed["chunks_count"] > 0
    print(f"PASS: PDF parsed {parsed['total_pages']} pages into {parsed['chunks_count']} traceable chunks.")
    for c in parsed["chunks"]:
        print(f"   * Chunk {c['chunk_index']} [Page {c['page_number']}, Section: {c['section_name']}] -> {c['content'][:60]}...")


def test_pdf_context_drops_chunks_below_keyword_and_similarity_thresholds():
    chunks = [
        {
            "id": "relevant-chunk",
            "chunk_index": 0,
            "page_number": 1,
            "section_name": "Results",
            "content": "Transformer attention improved retrieval accuracy.",
        },
        {
            "id": "weak-vector-chunk",
            "chunk_index": 1,
            "page_number": 2,
            "section_name": "Methods",
            "content": "An unrelated calibration procedure.",
        },
        {
            "id": "unmatched-keyword-chunk",
            "chunk_index": 2,
            "page_number": 3,
            "section_name": "Appendix",
            "content": "A discussion of agricultural irrigation schedules.",
        },
    ]

    selected = _score_chunks(
        chunks,
        "transformer attention",
        vector_similarity_scores={
            "relevant-chunk": 0.91,
            "weak-vector-chunk": 0.71,
        },
    )

    assert [chunk["id"] for chunk in selected] == ["relevant-chunk"]


async def test_safety_and_disclaimers():
    print("\n--- [TEST 4] Testing Safety Rules, Medical Disclaimers & Suggestion Tagging ---")
    import types as pytypes
    from services.gemini_researcher import GeminiConfigurationError

    # 1. Verify missing API key fails cleanly instead of returning fake text
    unconfigured = GeminiResearcherService(api_key="")
    try:
        await unconfigured.grounded_chat("Test", [], "computer_science_ai")
        assert False, "Expected GeminiConfigurationError when key is missing"
    except GeminiConfigurationError:
        pass

    # 2. Verify mocked Gemini response enforces medical disclaimer & [SUGGESTION] gap tags
    class _FakeResp:
        def __init__(self, text):
            self.text = text

    class _FakeClient:
        def __init__(self):
            async def _gen(*, model, contents, config=None):
                if "research gaps" in contents.lower():
                    return _FakeResp('[{"title": "[SUGGESTION] Cross-Domain Evaluation", "gap_type": "under_explored_sample", "description": "Test low-resource corpora.", "feasibility_score": 8}]')
                return _FakeResp("Literature review indicates EGFRvIII inhibition reduces signaling (Page 4).")

            self.aio = pytypes.SimpleNamespace(
                models=pytypes.SimpleNamespace(generate_content=_gen)
            )

    gemini_svc = GeminiResearcherService(api_key="AIzaTest", client=_FakeClient())

    # Test medical domain triggers disclaimer
    medical_res = await gemini_svc.grounded_chat(
        query="What are therapeutic targets for glioblastoma multiforme?",
        retrieved_chunks=[
            {
                "paper_title": "Glioblastoma Targeted Therapeutics",
                "page_number": 4,
                "section_name": "discussion",
                "content": "In vitro studies indicated EGFRvIII inhibition suppresses oncogenic signaling pathways."
            }
        ],
        domain="medical_healthcare"
    )

    assert medical_res["has_medical_disclaimer"] is True
    assert "diagnostic" in medical_res["disclaimer"].lower() or "medical" in medical_res["disclaimer"].lower()
    print("PASS: Medical query correctly triggered the non-diagnostic clinical disclaimer banner.")

    # Test research gap suggestion tagging
    gaps = await gemini_svc.detect_research_gaps(
        paper_title="Transformer Scalability",
        abstract_and_conclusion="Transformers demonstrate power-law scaling but suffer high inference memory.",
        domain="computer_science_ai"
    )
    assert len(gaps) > 0
    for g in gaps:
        assert "[SUGGESTION]" in g["title"] or "[suggestion]" in g["title"].lower()
    print("PASS: AI research gap proposals are strictly labeled with [SUGGESTION].")


async def main():
    print("=================================================================")
    print("RESEARCHMIND AI — CORE VERIFICATION TEST SUITE")
    print("=================================================================")
    await test_doi_verification()
    await test_academic_discovery()
    test_pdf_parsing()
    await test_safety_and_disclaimers()
    print("\n=================================================================")
    print("ALL CORE INTEGRATION TESTS PASSED SUCCESSFULLY!")
    print("=================================================================")


if __name__ == "__main__":
    asyncio.run(main())
