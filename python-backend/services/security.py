"""
Security utilities and middleware for ResearchMind AI FastAPI backend.
Provides:
- Explicit CORS origin parsing (never wildcard with credentials)
- HTTP security headers middleware
- In-memory sliding-window rate limiting
- Optional Bearer / API-key & Supabase HS256 JWT verification
- Safe filename and identifier validation helpers
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Deque, Dict, List, Optional

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("researchmind.security")

DEFAULT_ALLOWED_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
DOC_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
DOI_SAFE_PATTERN = re.compile(r"^10\.\d{4,9}/[^\s<>\"']+$")


def get_allowed_origins() -> List[str]:
    """
    Returns explicitly configured CORS origins.
    Wildcards ('*') are stripped so allow_credentials=True cannot be paired with '*'.
    """
    raw = os.getenv("CORS_ALLOWED_ORIGINS", "")
    if not raw.strip():
        return list(DEFAULT_ALLOWED_ORIGINS)

    origins = [
        o.strip().rstrip("/")
        for o in raw.split(",")
        if o.strip() and o.strip() != "*"
    ]
    return origins or list(DEFAULT_ALLOWED_ORIGINS)


def sanitize_filename(filename: Optional[str]) -> str:
    """Strips path separators and control characters from uploaded filenames."""
    base = os.path.basename(filename or "document.pdf")
    cleaned = re.sub(r"[\x00-\x1f\x7f<>:\"/\\|?*]+", "_", base).strip(" .")
    if not cleaned:
        cleaned = "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:180]


def validate_doc_id(doc_id: str) -> str:
    """Validates document identifiers to prevent path traversal or injection."""
    clean = (doc_id or "").strip()
    if not DOC_ID_PATTERN.match(clean) or ".." in clean:
        raise HTTPException(status_code=400, detail="Invalid document identifier.")
    return clean


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def verify_supabase_hs256_jwt(token: str, secret: str) -> Optional[Dict[str, object]]:
    """
    Verifies an HS256 JWT (such as a Supabase access token) using stdlib HMAC.
    Returns decoded claims on success, or None if invalid/expired.
    """
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        header = json.loads(_b64url_decode(header_b64))
        if header.get("alg") != "HS256":
            return None

        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(
            secret.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None

        claims = json.loads(_b64url_decode(payload_b64))
        exp = claims.get("exp")
        if exp is not None and float(exp) < time.time():
            return None
        nbf = claims.get("nbf")
        if nbf is not None and float(nbf) > time.time() + 30:
            return None
        return claims
    except Exception:
        return None


async def verify_api_access(request: Request) -> Optional[Dict[str, object]]:
    """
    FastAPI dependency enforcing API token or Supabase JWT authentication when
    REQUIRE_AUTH=true or when API_AUTH_TOKEN / SUPABASE_JWT_SECRET is configured.
    In local unconfigured dev mode (no secrets set and REQUIRE_AUTH != true),
    requests are permitted so local UI & tests work seamlessly.
    """
    require_auth = os.getenv("REQUIRE_AUTH", "").strip().lower() in ("1", "true", "yes")
    api_token = os.getenv("API_AUTH_TOKEN", "").strip()
    jwt_secret = os.getenv("SUPABASE_JWT_SECRET", "").strip()

    if not require_auth and not api_token and not jwt_secret:
        return None

    if require_auth and not api_token and not jwt_secret:
        raise HTTPException(
            status_code=503,
            detail="Authentication is required but server credentials are not configured.",
        )

    auth_header = request.headers.get("Authorization", "").strip()
    x_api_key = request.headers.get("X-API-Key", "").strip()

    bearer_token = ""
    if auth_header.lower().startswith("bearer "):
        bearer_token = auth_header[7:].strip()

    if api_token:
        candidate = x_api_key or bearer_token
        if candidate and hmac.compare_digest(candidate, api_token):
            return {"auth_type": "api_token"}

    if jwt_secret and bearer_token:
        claims = verify_supabase_hs256_jwt(bearer_token, jwt_secret)
        if claims is not None:
            return {"auth_type": "supabase_jwt", "sub": claims.get("sub"), "claims": claims}

    raise HTTPException(
        status_code=401,
        detail="Missing or invalid authentication credentials.",
        headers={"WWW-Authenticate": "Bearer"},
    )


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Adds baseline security headers to all FastAPI responses."""

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        path = request.url.path
        if path.startswith("/pdf") or path.startswith("/api/research/chat"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    """
    In-memory sliding-window rate limiter per client IP and route tier.
    Controlled by RATE_LIMIT_ENABLED (default true) and RATE_LIMIT_PER_MINUTE (default 120).
    """

    def __init__(self, app):
        super().__init__(app)
        self._lock = Lock()
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next):
        enabled = os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower() not in (
            "0",
            "false",
            "no",
        )
        if not enabled or request.method == "OPTIONS" or request.url.path in ("/", "/health"):
            return await call_next(request)

        try:
            general_limit = max(10, int(os.getenv("RATE_LIMIT_PER_MINUTE", "120")))
        except ValueError:
            general_limit = 120

        path = request.url.path
        if path.startswith("/api/research/chat") or path.startswith("/pdf/parse"):
            bucket_name = "heavy"
            limit = max(5, min(general_limit, int(os.getenv("HEAVY_RATE_LIMIT_PER_MINUTE", "30"))))
        else:
            bucket_name = "general"
            limit = general_limit

        client_ip = request.client.host if request.client else "unknown"
        key = f"{client_ip}:{bucket_name}"
        now = time.monotonic()
        window_seconds = 60.0

        with self._lock:
            q = self._buckets[key]
            while q and now - q[0] > window_seconds:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please retry shortly."},
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)

        return await call_next(request)
