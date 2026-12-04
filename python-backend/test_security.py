"""
Security Regression Test Suite for ResearchMind AI Backend.
Verifies:
1. Explicit CORS origin configuration (no wildcard with credentials)
2. HTTP security headers on responses
3. API Token & Supabase HS256 JWT authentication enforcement
4. Rate limiting middleware (HTTP 429)
5. PDF upload validation (extension, MIME, %PDF- magic bytes, max size, filename sanitization, doc_id validation)
6. PDF page limit enforcement
7. Path traversal rejection on /api/research/paper/{paper_id} and Crossref DOI
"""

import asyncio
import base64
import hashlib
import hmac
import json
import os
import time
import fitz
from httpx import AsyncClient, ASGITransport

from main import app
from services.crossref_client import CrossrefClient
from services.pdf_parser import AcademicPDFParser
from services.security import get_allowed_origins, sanitize_filename


def _make_hs256_jwt(payload: dict, secret: str) -> str:
    def _b64(obj: dict) -> str:
        raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    header_b64 = _b64({"alg": "HS256", "typ": "JWT"})
    payload_b64 = _b64(payload)
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{header_b64}.{payload_b64}.{sig_b64}"


async def run_security_tests():
    # 1. CORS origin parsing never returns '*'
    os.environ["CORS_ALLOWED_ORIGINS"] = "*, https://app.example.com/"
    origins = get_allowed_origins()
    assert "*" not in origins
    assert origins == ["https://app.example.com"]
    os.environ.pop("CORS_ALLOWED_ORIGINS", None)
    assert "*" not in get_allowed_origins()

    # 2. Filename sanitization
    assert sanitize_filename("../../etc/passwd") == "passwd.pdf"
    assert sanitize_filename("..\\..\\evil\x00.pdf") == "evil_.pdf"

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 3. Security headers present
        res = await client.get("/health")
        assert res.status_code == 200
        assert res.headers.get("x-content-type-options") == "nosniff"
        assert res.headers.get("x-frame-options") == "DENY"

        # 4. Cache-Control: no-store on /pdf/*
        res = await client.get("/pdf/documents")
        assert res.status_code == 200
        assert res.headers.get("cache-control") == "no-store"

        # 5. Invalid doc_id rejected
        res = await client.get("/pdf/documents/..%2F..%2Fsecret")
        assert res.status_code in (400, 404)
        res = await client.get("/pdf/documents/bad..id")
        assert res.status_code == 400

        # 6. Invalid paper_id rejected
        res = await client.get("/api/research/paper/..%2Fetc")
        assert res.status_code in (400, 404)
        res = await client.get("/api/research/paper/crossref:10.1000..evil")
        assert res.status_code == 400

        # 7. PDF upload checks: bad extension, bad content-type, bad magic bytes, oversized
        res = await client.post(
            "/pdf/parse",
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        assert res.status_code == 400

        res = await client.post(
            "/pdf/parse",
            files={"file": ("notes.pdf", b"not a real pdf", "text/html")},
        )
        assert res.status_code == 400

        res = await client.post(
            "/pdf/parse",
            files={"file": ("notes.pdf", b"<html>fake</html>", "application/pdf")},
        )
        assert res.status_code == 400

        os.environ["MAX_PDF_UPLOAD_MB"] = "1"
        try:
            oversized = b"%PDF-1.4\n" + (b"0" * (1024 * 1024 + 64))
            res = await client.post(
                "/pdf/parse",
                files={"file": ("big.pdf", oversized, "application/pdf")},
            )
            assert res.status_code == 413
        finally:
            os.environ.pop("MAX_PDF_UPLOAD_MB", None)

        # 8. Auth enforcement tests (API token + Supabase HS256 JWT + fail-closed REQUIRE_AUTH)
        try:
            os.environ["REQUIRE_AUTH"] = "true"
            res = await client.get("/pdf/documents")
            assert res.status_code == 503

            os.environ["API_AUTH_TOKEN"] = "super-secret-token"
            res = await client.get("/pdf/documents")
            assert res.status_code == 401

            res = await client.get("/pdf/documents", headers={"X-API-Key": "wrong"})
            assert res.status_code == 401

            res = await client.get("/pdf/documents", headers={"X-API-Key": "super-secret-token"})
            assert res.status_code == 200

            jwt_secret = "test-supabase-jwt-secret"
            os.environ["SUPABASE_JWT_SECRET"] = jwt_secret
            valid_jwt = _make_hs256_jwt(
                {"sub": "user-123", "exp": int(time.time()) + 300}, jwt_secret
            )
            expired_jwt = _make_hs256_jwt(
                {"sub": "user-123", "exp": int(time.time()) - 10}, jwt_secret
            )
            res = await client.get(
                "/pdf/documents", headers={"Authorization": f"Bearer {valid_jwt}"}
            )
            assert res.status_code == 200

            res = await client.get(
                "/pdf/documents", headers={"Authorization": f"Bearer {expired_jwt}"}
            )
            assert res.status_code == 401

            # /health stays accessible without credentials
            res = await client.get("/health")
            assert res.status_code == 200
        finally:
            os.environ.pop("REQUIRE_AUTH", None)
            os.environ.pop("API_AUTH_TOKEN", None)
            os.environ.pop("SUPABASE_JWT_SECRET", None)

        # 9. Rate limiter triggers HTTP 429
        os.environ["RATE_LIMIT_PER_MINUTE"] = "10"
        try:
            statuses = []
            for _ in range(15):
                r = await client.get("/api/research/sources")
                statuses.append(r.status_code)
            assert 429 in statuses, f"Expected 429 in {statuses}"
        finally:
            os.environ.pop("RATE_LIMIT_PER_MINUTE", None)

    # 10. PDF page limit enforcement
    doc = fitz.open()
    for _ in range(3):
        doc.new_page()
    pdf_bytes = doc.tobytes()
    doc.close()
    os.environ["MAX_PDF_PAGES"] = "2"
    try:
        try:
            AcademicPDFParser().parse_pdf_bytes(pdf_bytes)
            assert False, "Expected ValueError when exceeding MAX_PDF_PAGES"
        except ValueError:
            pass
    finally:
        os.environ.pop("MAX_PDF_PAGES", None)

    # 11. Crossref rejects malformed/traversal DOIs before making HTTP requests
    bad_doi_res = await CrossrefClient().verify_doi("10.1000/../secret")
    assert bad_doi_res["is_valid"] is False

    print("ALL SECURITY TESTS PASSED!")


if __name__ == "__main__":
    asyncio.run(run_security_tests())
