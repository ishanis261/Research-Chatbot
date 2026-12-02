"""
Centralized Security Utilities for ResearchMind AI Backend.
Handles secret/path redaction for logs, strict CORS origin parsing,
upload filename sanitization, and PDF signature inspection.
"""

import logging
import os
import re
from typing import Iterable, List, Optional


DEFAULT_CORS_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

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
    Parses CORS_ORIGINS from configuration into an explicit list of trusted HTTP(S) origins.
    Never permits wildcard '*' origins (falling back to safe local development origins instead).
    """
    raw = raw_origins if raw_origins is not None else os.getenv("CORS_ORIGINS", "")
    origins: List[str] = []
    seen = set()

    for entry in raw.split(","):
        origin = entry.strip().rstrip("/")
        if not origin or origin == "*":
            continue
        if "*" in origin:
            continue
        if not re.match(r"^https?://[A-Za-z0-9.\-:]+$", origin):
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
