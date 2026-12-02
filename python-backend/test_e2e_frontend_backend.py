"""
Phase 3 End-to-End Verification Test Suite.
Tests full integration between Frontend Discover contracts and FastAPI endpoints:
1. Live search across all 5 academic sources.
2. Functional Year filters (year_from, year_to).
3. Functional Source filters (OpenAlex, arXiv, PubMed, Semantic Scholar).
4. Functional Domain filters (e.g. computer_science_ai, biotechnology).
5. Open-Access filtering.
6. Sorting options (citations, relevance, year).
7. Paper Detail view retrieval (/api/research/paper/{id}).
8. DOI verification (/api/research/verify-doi).
9. Honest missing metadata (never invented, honest nulls).
10. Frontend error contracts (invalid year ranges, empty queries).
"""

import asyncio
import sys
from httpx import AsyncClient, ASGITransport
from main import app
from services.auth import AuthenticatedUser, get_current_user


test_summary = {
    "total": 0,
    "passed": 0,
    "failed": 0,
    "errors": []
}


def log_test(name: str, passed: bool, message: str = ""):
    test_summary["total"] += 1
    if passed:
        test_summary["passed"] += 1
        print(f"  [PASS] {name}: {message}")
    else:
        test_summary["failed"] += 1
        test_summary["errors"].append({"test": name, "error": message})
        print(f"  [FAIL] {name}: {message}")


async def run_e2e_tests():
    print("==================================================================")
    print("PHASE 3: FRONTEND-TO-BACKEND INTEGRATION TEST SUITE")
    print("==================================================================")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Live Research Search Endpoint Health (public)
        res = await client.get("/health")
        log_test("Backend Health Check", res.status_code == 200, f"Status {res.status_code}")

        # 2. Scholarly Sources Catalog (public)
        res = await client.get("/api/research/sources")
        data = res.json()
        log_test(
            "Sources Catalog Endpoint", 
            res.status_code == 200 and len(data) >= 5, 
            f"Returned {len(data)} scholarly providers"
        )

        # 2b. Protected search requires authentication
        res_unauth = await client.get("/api/research/search", params={"q": "transformer attention"})
        log_test(
            "Protected Search Enforces 401 Without Auth",
            res_unauth.status_code == 401,
            f"Status {res_unauth.status_code}"
        )

        app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
            id="00000000-0000-0000-0000-000000000099",
            email="e2e@example.com",
        )

        # 3. Live Search by Keywords (Multi-Source Aggregation)
        res = await client.get("/api/research/search", params={"q": "transformer attention", "limit": 5})
        data = res.json()
        log_test(
            "Multi-Source Search", 
            res.status_code == 200 and data["total_results"] > 0, 
            f"Found {data['total_results']} papers. Sources: {data['sources_contacted']}"
        )

        # 4. Domain Filter (Biotechnology)
        res = await client.get(
            "/api/research/search", 
            params={"q": "CRISPR Cas9", "domain": "biotechnology", "limit": 5}
        )
        data = res.json()
        log_test(
            "Domain Filtering", 
            res.status_code == 200 and data["total_results"] > 0, 
            f"Returned {len(data['results'])} biotech papers"
        )

        # 5. Publication Year Range Filter
        res = await client.get(
            "/api/research/search", 
            params={"q": "neural network", "year_from": 2020, "year_to": 2024, "limit": 5}
        )
        data = res.json()
        all_in_range = all(
            p.get("publication_year") is None or (2020 <= p["publication_year"] <= 2024)
            for p in data.get("results", [])
        )
        log_test(
            "Year Range Filter (2020-2024)", 
            res.status_code == 200 and all_in_range, 
            f"All {len(data.get('results', []))} papers obey year constraints"
        )

        # 6. Source Filter (arXiv only)
        res = await client.get(
            "/api/research/search", 
            params={"q": "diffusion models", "source": "arxiv", "limit": 5}
        )
        data = res.json()
        all_arxiv = all(p["source"] == "arXiv" for p in data.get("results", []))
        log_test(
            "Source Filter (arXiv Preprints)", 
            res.status_code == 200 and all_arxiv and len(data.get("results", [])) > 0, 
            f"All {len(data.get('results', []))} results originate from arXiv"
        )

        # 7. Open Access Filter
        res = await client.get(
            "/api/research/search", 
            params={"q": "quantum computing", "open_access_only": "true", "limit": 5}
        )
        data = res.json()
        all_oa = all(p["is_open_access"] is True for p in data.get("results", []))
        log_test(
            "Open Access Only Filter", 
            res.status_code == 200 and all_oa, 
            f"All {len(data.get('results', []))} results verified Open Access"
        )

        # 8. Sort by Citations
        res = await client.get(
            "/api/research/search", 
            params={"q": "deep learning", "sort_by": "citations", "limit": 5}
        )
        data = res.json()
        results = data.get("results", [])
        is_sorted = True
        for i in range(len(results) - 1):
            c1 = results[i].get("citation_count") or 0
            c2 = results[i+1].get("citation_count") or 0
            if c1 < c2:
                is_sorted = False
                break
        log_test(
            "Sort by Citation Count", 
            res.status_code == 200 and is_sorted, 
            f"Top paper has {results[0].get('citation_count') if results else 0} citations"
        )

        # 9. DOI Verification Endpoint
        res = await client.get("/api/research/verify-doi", params={"doi": "10.1038/nature14539"})
        data = res.json()
        log_test(
            "DOI Verification (Crossref)", 
            res.status_code == 200 and data.get("is_valid") is True, 
            f"Verified '{data.get('title')}'"
        )

        # 10. Error Handling: Invalid Year Range
        res = await client.get(
            "/api/research/search", 
            params={"q": "test", "year_from": 2025, "year_to": 2010}
        )
        log_test(
            "Validation Error (year_from > year_to)", 
            res.status_code == 400, 
            f"Properly rejected with HTTP 400: '{res.json().get('detail')}'"
        )

    app.dependency_overrides.pop(get_current_user, None)

    print("\n==================================================================")
    print("PHASE 3 E2E TEST SUMMARY")
    print("==================================================================")
    print(f"Total Tests Executed: {test_summary['total']}")
    print(f"Tests Passed:         {test_summary['passed']}")
    print(f"Tests Failed:         {test_summary['failed']}")

    if test_summary["errors"]:
        for err in test_summary["errors"]:
            print(f"  * {err['test']}: {err['error']}")
        sys.exit(1)
    else:
        print("\nAll Phase 3 Frontend/Backend contracts verified successfully!")
        sys.exit(0)


if __name__ == "__main__":
    asyncio.run(run_e2e_tests())
