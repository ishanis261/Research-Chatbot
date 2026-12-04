"""Security helpers, request middleware, upload validation, and log redaction."""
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
from typing import Deque, Dict, Iterable, List, Optional

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("researchmind.security")

DEFAULT_ALLOWED_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
DOC_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
DOI_SAFE_PATTERN = re.compile(r"^10\.\d{4,9}/[^\s<>\"']+$")


def get_allowed_origins() -> List[str]:
    """Returns explicitly configured CORS origins without permitting wildcards."""
    raw = os.getenv("CORS_ALLOWED_ORIGINS") or os.getenv("CORS_ORIGINS", "")
    return parse_cors_origins(raw)


def sanitize_filename(filename: Optional[str]) -> str:
    """Strips path separators and control characters from uploaded filenames."""
    normalized = (filename or "document.pdf").replace("\\", "/")
    base = normalized.rsplit("/", 1)[-1]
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
            try:
                configured_heavy_limit = int(os.getenv("HEAVY_RATE_LIMIT_PER_MINUTE", "30"))
            except ValueError:
                configured_heavy_limit = 30
            limit = max(5, min(general_limit, configured_heavy_limit))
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


DEFAULT_CORS_ORIGINS = DEFAULT_ALLOWED_ORIGINS

SAFE_FILENAME_CHARS_RE = re.compile(r"[^A-Za-z0-9._ -]+")
PDF_MAGIC_RE = re.compile(rb"%PDF-\d\.\d")
GOOGLE_API_KEY_RE = re.compile(r"AIza[0-9A-Za-z\-_]{10,}")
BEARER_TOKEN_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
QUERY_SECRET_RE = re.compile(
    r"([?&](?:api_key|key|token|secret|password)=)[^&\s]+",
    re.IGNORECASE,
)
WINDOWS_PATH_RE = re.compile(r"[A-Za-z]:\\(?:[^\s\"'<>|:*?\\]+\\)*[^\s\"'<>|:*?\\]*")
POSIX_INTERNAL_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9:/])/(?:home|Users|var|etc|app|opt|tmp|usr|srv|root)/[^\s\"']+"
)


def redact_sensitive_text(
    text: Optional[str],
    extra_secrets: Optional[Iterable[Optional[str]]] = None,
) -> str:
    """
    Redacts API keys, bearer tokens, query credentials, and internal filesystem paths
    before writing diagnostic messages to server logs.
    """
    if not text:
        return ""
    cleaned = str(text)
    if extra_secrets:
        for secret in extra_secrets:
            if secret and len(secret) > 4:
                cleaned = cleaned.replace(secret, "[REDACTED]")
    cleaned = GOOGLE_API_KEY_RE.sub("[REDACTED_API_KEY]", cleaned)
    cleaned = BEARER_TOKEN_RE.sub(r"\1[REDACTED_TOKEN]", cleaned)
    cleaned = QUERY_SECRET_RE.sub(r"\1[REDACTED]", cleaned)
    cleaned = WINDOWS_PATH_RE.sub("[INTERNAL_PATH]", cleaned)
    cleaned = POSIX_INTERNAL_PATH_RE.sub("[INTERNAL_PATH]", cleaned)
    return cleaned


def log_sanitized_error(
    logger: logging.Logger,
    context: str,
    exc: Optional[BaseException] = None,
    level: int = logging.WARNING,
) -> None:
    """Logs exception metadata server-side with secrets and internal paths redacted."""
    if exc is None:
        logger.log(level, "%s", redact_sensitive_text(context))
        return
    exc_type = type(exc).__name__
    exc_msg = redact_sensitive_text(str(exc))
    logger.log(level, "%s (%s: %s)", redact_sensitive_text(context), exc_type, exc_msg)


def parse_cors_origins(raw_origins: Optional[str] = None) -> List[str]:
    """
    Parses configured CORS origins into an explicit list of trusted HTTP(S) origins.
    Never permits wildcard '*' origins (falling back to safe local development origins instead).
    """
    raw = raw_origins
    if raw is None:
        raw = os.getenv("CORS_ALLOWED_ORIGINS") or os.getenv("CORS_ORIGINS", "")
    origins: List[str] = []
    seen = set()

    for entry in raw.split(","):
        origin = entry.strip().rstrip("/")
        if not origin or origin == "*":
            continue
        if "*" in origin:
            continue
        if not re.fullmatch(r"https?://[A-Za-z0-9.\-]+(?::\d{1,5})?", origin):
            continue
        if origin not in seen:
            seen.add(origin)
            origins.append(origin)

    if not origins:
        return list(DEFAULT_CORS_ORIGINS)
    return origins


def sanitize_upload_filename(
    filename: Optional[str],
    default_name: str = "uploaded_document.pdf",
    max_length: int = 160,
) -> str:
    """
    Strips directory traversal segments, null bytes, and unsafe characters from
    user-supplied upload filenames so they are safe for storage metadata and UI display.
    """
    if not filename:
        return default_name

    # Normalize both Windows and POSIX path separators before taking basename
    normalized = str(filename).replace("\x00", "").replace("\\", "/").strip()
    basename = normalized.rsplit("/", 1)[-1].strip()
    basename = basename.lstrip(".")
    basename = SAFE_FILENAME_CHARS_RE.sub("_", basename)
    basename = re.sub(r"\s+", " ", basename).strip(" ._")

    if not basename:
        return default_name

    if not basename.lower().endswith(".pdf"):
        basename = f"{basename}.pdf"

    if len(basename) > max_length:
        stem = basename[:-4][: max_length - 4].rstrip(" ._")
        basename = f"{stem or 'document'}.pdf"

    return basename


def is_valid_pdf_signature(header_bytes: bytes) -> bool:
    """
    Verifies that file bytes begin with a genuine PDF header signature (%PDF-1.x / %PDF-2.x)
    within the first 1024 bytes (allowing leading BOM/whitespace per PDF specification).
    """
    if not header_bytes:
        return False
    head = header_bytes[:1024]
    return bool(PDF_MAGIC_RE.search(head))


class AuthenticatedSupabaseUser:
    """Verified identity extracted from a Supabase access token."""

    def __init__(self, user_id: str, email: Optional[str] = None, role: str = "authenticated"):
        self.user_id = user_id
        self.email = email
        self.role = role


def verify_supabase_access_token(token: str) -> AuthenticatedSupabaseUser:
    """
    Verifies a Supabase access token locally.

    Supports Supabase asymmetric JWKS verification (preferred) and legacy HS256
    JWT secret verification. It never accepts a caller-supplied user ID as identity.
    """
    if not token:
        raise ValueError("Missing bearer token")

    try:
        import jwt
    except ImportError as exc:
        raise RuntimeError("PyJWT is required for Supabase access-token verification") from exc

    supabase_url = os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL")
    jwt_secret = os.getenv("SUPABASE_JWT_SECRET", "").strip()

    try:
        claims: dict
        if jwt_secret:
            claims = jwt.decode(
                token,
                jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                options={"verify_aud": True, "verify_exp": True},
            )
        else:
            if not supabase_url:
                raise RuntimeError("SUPABASE_URL or SUPABASE_JWT_SECRET must be configured")

            jwks_url = supabase_url.rstrip("/") + "/auth/v1/.well-known/jwks.json"
            jwks_client = jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=300)
            signing_key = jwks_client.get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256", "ES256"],
                audience="authenticated",
                options={"verify_aud": True, "verify_exp": True},
            )
    except jwt.PyJWTError as exc:
        raise ValueError("Invalid or expired Supabase access token") from exc

    subject = str(claims.get("sub") or "").strip()
    if not subject:
        raise ValueError("Supabase access token has no subject")

    role = str(claims.get("role") or "authenticated")
    if role not in {"authenticated", "service_role"}:
        raise ValueError("Supabase access token role is not authorized")

    return AuthenticatedSupabaseUser(
        user_id=subject,
        email=claims.get("email") if isinstance(claims.get("email"), str) else None,
        role=role,
    )
