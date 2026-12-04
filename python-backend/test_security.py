"""
Phase 1 Security Hardening Test Suite for ResearchMind AI Backend.
Verifies CORS restrictions, PDF upload protections, sliding-window rate limiting,
safe error responses (no tracebacks/paths/secrets), HTTPS enforcement, and XXE XML defense.
"""

import asyncio
import os
import types as pytypes
import fitz
import httpx
from httpx import ASGITransport, AsyncClient

import main as backend_main
from routers import discovery as discovery_router
from routers import pdf as pdf_router
from routers import research as research_router
from routers import verify as verify_router
from services import academic_discovery, arxiv_client
from services.aggregator import AcademicAggregator
from services.crossref_client import CrossrefClient
from services.gemini_researcher import GeminiResearcherService
from services.rate_limiter import rate_limiter
from services.auth import AuthenticatedUser, get_current_user
from services.security import (
    is_valid_pdf_signature,
    parse_cors_origins,
    redact_sensitive_text,
    sanitize_upload_filename,
)


def _make_pdf_bytes(num_pages: int = 1, text: str = "Academic PDF test content.") -> bytes:
    doc = fitz.open()
    for idx in range(num_pages):
        page = doc.new_page()
        page.insert_text((72, 72), f"Page {idx + 1}: {text}")
    data = doc.tobytes()
    doc.close()
    return data


async def test_cors_hardening():
    # 1. Origin parser never permits wildcards
    assert parse_cors_origins("*") == ["http://localhost:3000", "http://127.0.0.1:3000"]
    assert parse_cors_origins("https://app.example.com/, *, http://localhost:3000") == [
        "https://app.example.com",
        "http://localhost:3000",
    ]
    assert "*" not in backend_main.allowed_origins

    transport = ASGITransport(app=backend_main.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 2. Trusted origin is allowed + credentials permitted
        res_ok = await client.get("/health", headers={"Origin": "http://localhost:3000"})
        assert res_ok.status_code == 200
        assert res_ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
        assert res_ok.headers.get("access-control-allow-credentials") == "true"
        assert res_ok.headers.get("x-content-type-options") == "nosniff"
        assert res_ok.headers.get("x-frame-options") == "DENY"

        # 3. Untrusted origin is NOT allowed
        res_bad = await client.get("/health", headers={"Origin": "https://evil.example.com"})
        assert res_bad.status_code == 200
        assert "access-control-allow-origin" not in res_bad.headers

        # 4. Preflight OPTIONS works with restricted methods/headers
        res_pre = await client.options(
            "/api/research/chat",
            headers={
                "Origin": "http://127.0.0.1:3000",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type",
            },
        )
        assert res_pre.status_code == 200
        assert res_pre.headers.get("access-control-allow-origin") == "http://127.0.0.1:3000"
        assert "*" not in (res_pre.headers.get("access-control-allow-methods") or "")

        res_private = await client.get("/pdf/documents")
        assert res_private.status_code == 401
        assert res_private.headers.get("cache-control") == "no-store"

    print("[PASS] CORS hardening (trusted origin, blocked untrusted origin, no wildcard)")


async def test_pdf_upload_security():
    # Filename sanitization prevents traversal & unsafe chars
    assert sanitize_upload_filename("../../etc/passwd\x00.pdf") == "passwd.pdf"
    assert sanitize_upload_filename("..\\..\\Windows\\system32\\cmd.pdf") == "cmd.pdf"
    assert sanitize_upload_filename(None) == "uploaded_document.pdf"
    assert is_valid_pdf_signature(b"%PDF-1.7\n...") is True
    assert is_valid_pdf_signature(b"<html>bad</html>") is False

    rate_limiter.clear()
    old_mb = os.environ.get("MAX_PDF_UPLOAD_MB")
    old_pages = os.environ.get("MAX_PDF_PAGES")
    old_rl = os.environ.get("RATE_LIMIT_PDF_UPLOAD_PER_MIN")
    os.environ["RATE_LIMIT_PDF_UPLOAD_PER_MIN"] = "50"

    orig_pdf_store = pdf_router.supabase_store

    class _StubPdfStore:
        def __init__(self):
            self.docs = {}

        def upload_and_index_pdf(self, user, safe_filename, content, parsed_result, domain, workspace_id):
            doc_id = f"doc-{len(self.docs) + 1}"
            item = {
                "id": doc_id,
                "user_id": user.id,
                "filename": safe_filename,
                "domain": domain,
                "workspace_id": workspace_id,
                "pages": parsed_result.get("pages", 1),
                "total_pages": parsed_result.get("total_pages", 1),
                "chunk_count": parsed_result.get("chunk_count", 0),
                "executive_summary": parsed_result.get("executive_summary", ""),
            }
            self.docs[doc_id] = item
            return item

        def delete_user_document(self, user, doc_id):
            self.docs.pop(doc_id, None)

    pdf_router.supabase_store = _StubPdfStore()
    transport = ASGITransport(app=backend_main.app)
    uploaded_ids = []
    backend_main.app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id="00000000-0000-0000-0000-000000000001",
        email="security-test@example.com",
    )
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Valid PDF accepted with sanitized filename
            valid_bytes = _make_pdf_bytes(num_pages=1)
            r_ok = await client.post(
                "/pdf/parse",
                files={"file": ("../../paper_test.pdf", valid_bytes, "application/pdf")},
                data={"domain": "computer_science_ai", "workspace_id": "ws-test"},
            )
            assert r_ok.status_code == 200, r_ok.text
            doc_json = r_ok.json()
            assert doc_json["filename"] == "paper_test.pdf"
            assert ".." not in doc_json["id"]
            uploaded_ids.append(doc_json["id"])

            # 2. Wrong extension rejected
            r_ext = await client.post(
                "/pdf/parse",
                files={"file": ("notes.txt", valid_bytes, "text/plain")},
            )
            assert r_ext.status_code == 400

            # 3. HTML/binary pretending to be .pdf rejected via magic-byte check
            r_spoof = await client.post(
                "/pdf/parse",
                files={"file": ("fake.pdf", b"<html><script>alert(1)</script></html>", "application/pdf")},
            )
            assert r_spoof.status_code == 400
            assert "signature" in r_spoof.json()["detail"].lower()

            # 4. Empty PDF rejected
            r_empty = await client.post(
                "/pdf/parse",
                files={"file": ("empty.pdf", b"", "application/pdf")},
            )
            assert r_empty.status_code == 400

            # 5. Malformed PDF rejected safely (400, no traceback/internal paths)
            r_corrupt = await client.post(
                "/pdf/parse",
                files={"file": ("corrupt.pdf", b"%PDF-1.4\nnot-actually-valid-pdf-objects", "application/pdf")},
            )
            assert r_corrupt.status_code == 400
            assert "traceback" not in r_corrupt.text.lower()
            assert "services\\" not in r_corrupt.text.lower()

            # 6. Oversized upload rejected with 413
            os.environ["MAX_PDF_UPLOAD_MB"] = "1"
            oversized = b"%PDF-1.4\n" + (b"0" * (1024 * 1024 + 64))
            r_big = await client.post(
                "/pdf/parse",
                files={"file": ("huge.pdf", oversized, "application/pdf")},
            )
            assert r_big.status_code == 413, r_big.text

            # 7. Excessive page count rejected with 413
            os.environ["MAX_PDF_PAGES"] = "2"
            three_page_pdf = _make_pdf_bytes(num_pages=3)
            r_pages = await client.post(
                "/pdf/parse",
                files={"file": ("many_pages.pdf", three_page_pdf, "application/pdf")},
            )
            assert r_pages.status_code == 413, r_pages.text
            assert "pages" in r_pages.json()["detail"].lower()

            # Cleanup test doc from store
            for did in uploaded_ids:
                await client.delete(f"/pdf/documents/{did}")
    finally:
        pdf_router.supabase_store = orig_pdf_store
        backend_main.app.dependency_overrides.pop(get_current_user, None)
        rate_limiter.clear()
        if old_mb is None:
            os.environ.pop("MAX_PDF_UPLOAD_MB", None)
        else:
            os.environ["MAX_PDF_UPLOAD_MB"] = old_mb
        if old_pages is None:
            os.environ.pop("MAX_PDF_PAGES", None)
        else:
            os.environ["MAX_PDF_PAGES"] = old_pages
        if old_rl is None:
            os.environ.pop("RATE_LIMIT_PDF_UPLOAD_PER_MIN", None)
        else:
            os.environ["RATE_LIMIT_PDF_UPLOAD_PER_MIN"] = old_rl

    print("[PASS] PDF upload security (size, signature, pages, malformed, traversal)")


async def test_rate_limiting():
    rate_limiter.clear()
    old_verify = os.environ.get("RATE_LIMIT_VERIFY_PER_MIN")
    old_chat = os.environ.get("RATE_LIMIT_CHAT_PER_MIN")
    os.environ["RATE_LIMIT_VERIFY_PER_MIN"] = "2"
    os.environ["RATE_LIMIT_CHAT_PER_MIN"] = "2"

    orig_verify = verify_router.discovery_service.verify_doi
    orig_chat = research_router.chat_researcher

    async def fake_verify(doi: str):
        return {"is_valid": False, "doi": doi, "status": "unverified"}

    class _FakeResp:
        def __init__(self, text):
            self.text = text

    class _FakeClient:
        def __init__(self):
            async def _gen(*, model, contents, config=None):
                return _FakeResp("Mocked complete answer.")

            self.aio = pytypes.SimpleNamespace(
                models=pytypes.SimpleNamespace(generate_content=_gen)
            )

    verify_router.discovery_service.verify_doi = fake_verify
    research_router.chat_researcher = research_router.ChatResearcherService(
        ai_service=GeminiResearcherService(api_key="AIzaTestKey123", client=_FakeClient())
    )

    transport = ASGITransport(app=backend_main.app)
    backend_main.app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id="00000000-0000-0000-0000-000000000002",
        email="rate-test@example.com",
    )
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r1 = await client.get("/verify/doi", params={"doi": "10.1000/test"})
            assert r1.status_code == 200
            assert r1.headers.get("x-ratelimit-limit") == "2"
            assert r1.headers.get("x-ratelimit-remaining") == "1"

            r2 = await client.get("/verify/doi", params={"doi": "10.1000/test"})
            assert r2.status_code == 200
            assert r2.headers.get("x-ratelimit-remaining") == "0"

            r3 = await client.get("/verify/doi", params={"doi": "10.1000/test"})
            assert r3.status_code == 429
            assert int(r3.headers.get("retry-after", "0")) >= 1
            assert "rate limit exceeded" in r3.json()["detail"].lower()

            # Client-provided workspace_id or spoofed headers do not bypass IP rate limit
            c1 = await client.post("/api/research/chat", json={"message": "Hello", "workspace_id": "ws-a"})
            c2 = await client.post("/api/research/chat", json={"message": "Hello", "workspace_id": "ws-b"})
            c3 = await client.post(
                "/api/research/chat",
                json={"message": "Hello", "workspace_id": "ws-c"},
                headers={"X-User-Id": "attacker-spoofed-id"},
            )
            assert c1.status_code == 200
            assert c2.status_code == 200
            assert c3.status_code == 429
    finally:
        backend_main.app.dependency_overrides.pop(get_current_user, None)
        rate_limiter.clear()
        verify_router.discovery_service.verify_doi = orig_verify
        research_router.chat_researcher = orig_chat
        if old_verify is None:
            os.environ.pop("RATE_LIMIT_VERIFY_PER_MIN", None)
        else:
            os.environ["RATE_LIMIT_VERIFY_PER_MIN"] = old_verify
        if old_chat is None:
            os.environ.pop("RATE_LIMIT_CHAT_PER_MIN", None)
        else:
            os.environ["RATE_LIMIT_CHAT_PER_MIN"] = old_chat

    print("[PASS] Rate limiting (429 status, Retry-After header, non-bypassable identity)")


async def test_safe_error_handling_and_redaction():
    # Redactor masks secrets and local paths
    masked = redact_sensitive_text(
        r"Error at C:\Users\alice\secret\app.py with key AIzaSyDTestSecretKey12345 and Bearer tok_abc123"
    )
    assert "AIzaSyD" not in masked
    assert "tok_abc123" not in masked
    assert "C:\\Users\\alice" not in masked

    # Simulated parser crash leaks no traceback, path, or secret
    orig_parse = pdf_router.parser.parse_pdf_bytes

    def exploding_parser(_bytes):
        raise RuntimeError(r"Crash in C:\secret\internal.py with key AIzaSecretLeakTest123")

    pdf_router.parser.parse_pdf_bytes = exploding_parser
    rate_limiter.clear()
    backend_main.app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id="00000000-0000-0000-0000-000000000003",
        email="error-test@example.com",
    )
    transport = ASGITransport(app=backend_main.app)
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post(
                "/pdf/parse",
                files={"file": ("test.pdf", _make_pdf_bytes(1), "application/pdf")},
            )
            assert res.status_code == 500
            body = res.text
            assert "AIzaSecretLeakTest123" not in body
            assert "C:\\secret" not in body
            assert "Traceback" not in body
    finally:
        backend_main.app.dependency_overrides.pop(get_current_user, None)
        pdf_router.parser.parse_pdf_bytes = orig_parse
        rate_limiter.clear()

    # Aggregator isolates provider errors safely without leaking raw exception messages
    agg = AcademicAggregator()
    orig_oa = agg.openalex.search

    async def crashing_oa(**kw):
        raise RuntimeError(r"Secret socket /home/app/token=xyz failed")

    agg.openalex.search = crashing_oa
    try:
        search_res = await agg.search(query="transformers", source="openalex")
        oa_err = search_res.source_errors.get("OpenAlex", "")
        assert "token=xyz" not in oa_err
        assert "/home/app" not in oa_err
    finally:
        agg.openalex.search = orig_oa

    print("[PASS] Safe error handling & secret/path redaction")


async def test_https_and_xml_hardening():
    # 1. Both arXiv clients enforce HTTPS endpoints
    assert academic_discovery.ARXIV_API_URL.startswith("https://")
    assert arxiv_client.ARXIV_API_URL.startswith("https://")

    # 2. Malicious XML entity-expansion payload is blocked safely by defusedxml
    xxe_payload = (
        b'<?xml version="1.0"?>'
        b'<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]>'
        b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>&lol2;</title></entry></feed>'
    )

    class _FakeResp:
        status_code = 200
        content = xxe_payload

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, *args, **kwargs):
            return _FakeResp()

    orig_arxiv_httpx = arxiv_client.httpx.AsyncClient
    orig_disc_httpx = academic_discovery.httpx.AsyncClient
    arxiv_client.httpx.AsyncClient = _FakeAsyncClient
    academic_discovery.httpx.AsyncClient = _FakeAsyncClient
    try:
        c = arxiv_client.ArXivClient()
        papers_c = await c.search("transformers")
        assert papers_c == []

        d = academic_discovery.AcademicDiscoveryService()
        papers_d = await d.search_arxiv("transformers")
        assert papers_d == []
    finally:
        arxiv_client.httpx.AsyncClient = orig_arxiv_httpx
        academic_discovery.httpx.AsyncClient = orig_disc_httpx

    print("[PASS] HTTPS enforcement & defusedxml XXE/entity-expansion blocking")


async def run_all():
    await test_cors_hardening()
    await test_pdf_upload_security()
    await test_rate_limiting()
    await test_safe_error_handling_and_redaction()
    await test_https_and_xml_hardening()
    print("\nALL PHASE 1 BACKEND SECURITY TESTS PASSED!")


if __name__ == "__main__":
    asyncio.run(run_all())
