"""
Supabase JWT Authentication & User-Scoped Client Helpers for FastAPI.
Verifies Supabase Auth Bearer tokens via JWKS (RS256/ES256), optional legacy HS256
JWT secret, or direct Supabase Auth token introspection fallback.
Never trusts client-supplied user IDs or exposes service-role credentials.
"""

import logging
import os
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Optional

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from supabase import Client, create_client
from supabase.lib.client_options import SyncClientOptions

from services.security import log_sanitized_error

logger = logging.getLogger("researchmind.auth")

_bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client_cache: Dict[str, PyJWKClient] = {}


@dataclass
class AuthenticatedUser:
    id: str
    email: Optional[str] = None
    access_token: str = ""
    user_metadata: Dict[str, Any] = field(default_factory=dict)
    role: str = "authenticated"

    @property
    def user_id(self) -> str:
        return self.id


AuthenticatedSupabaseUser = AuthenticatedUser


def get_supabase_url() -> str:
    return (
        os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL") or ""
    ).strip().rstrip("/")


def get_supabase_anon_key() -> str:
    return (
        os.getenv("SUPABASE_ANON_KEY") or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY") or ""
    ).strip()


def get_supabase_service_role_key() -> str:
    return os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()


def get_supabase_jwt_secret() -> str:
    return os.getenv("SUPABASE_JWT_SECRET", "").strip()


def is_supabase_configured() -> bool:
    url = get_supabase_url()
    anon = get_supabase_anon_key()
    service = get_supabase_service_role_key()
    if not url or "your-project.supabase.co" in url:
        return False
    if (not anon or anon.startswith("your-supabase")) and (
        not service or service.startswith("your-supabase")
    ):
        return False
    return True


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
    client = _jwks_client_cache.get(jwks_url)
    if client is None:
        client = PyJWKClient(jwks_url, cache_keys=True, lifespan=600)
        _jwks_client_cache[jwks_url] = client
    return client


def create_user_scoped_client(access_token: str) -> Client:
    """
    Creates a stateless Supabase client using the anon key and the user's Bearer JWT
    so PostgreSQL Row-Level Security (auth.uid()) and Storage RLS are strictly enforced.
    """
    url = get_supabase_url()
    key = get_supabase_anon_key() or get_supabase_service_role_key()
    if not url or not key or "your-project.supabase.co" in url:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in python-backend/.env.",
        )

    options = SyncClientOptions(
        headers={"Authorization": f"Bearer {access_token}"},
        auto_refresh_token=False,
        persist_session=False,
    )
    return create_client(url, key, options=options)


def create_admin_supabase_client() -> Client:
    """
    Creates a backend-only service-role Supabase client (never exposed to clients).
    Used only when verifying auth tokens directly or performing validated admin ops.
    """
    url = get_supabase_url()
    service_key = get_supabase_service_role_key()
    if not url or not service_key or service_key.startswith("your-supabase"):
        raise HTTPException(
            status_code=503,
            detail="Supabase backend credentials are not configured.",
        )
    options = SyncClientOptions(auto_refresh_token=False, persist_session=False)
    return create_client(url, service_key, options=options)


def verify_supabase_jwt(token: str) -> AuthenticatedUser:
    """
    Verifies a Supabase access token (JWT) using JWKS asymmetric signature,
    configured HS256 secret, or authoritative Supabase Auth /user validation.
    """
    if not token or not token.strip():
        raise HTTPException(status_code=401, detail="Authentication token is required.")

    if not is_supabase_configured():
        raise HTTPException(
            status_code=503,
            detail="Authentication service is not configured on backend. Configure SUPABASE_URL and keys in python-backend/.env.",
        )

    clean_token = token.strip()
    url = get_supabase_url()
    jwt_secret = get_supabase_jwt_secret()

    try:
        header = jwt.get_unverified_header(clean_token)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")

    alg = str(header.get("alg") or "").upper()
    claims: Optional[Dict[str, Any]] = None

    try:
        if alg.startswith(("RS", "ES", "PS")):
            jwks_client = _get_jwks_client(url)
            signing_key = jwks_client.get_signing_key_from_jwt(clean_token)
            claims = jwt.decode(
                clean_token,
                signing_key.key,
                algorithms=[alg],
                audience="authenticated",
                leeway=30,
                options={"verify_iat": False},
            )
        elif alg == "HS256" and jwt_secret and not jwt_secret.startswith("your-legacy"):
            claims = jwt.decode(
                clean_token,
                jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                leeway=30,
                options={"verify_iat": False},
            )
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=401,
            detail="Your session has expired. Please sign in again.",
        )
    except jwt.PyJWTError as exc:
        log_sanitized_error(logger, "JWT signature verification failed", exc)
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")

    if claims is not None:
        sub = str(claims.get("sub") or "").strip()
        if not sub:
            raise HTTPException(status_code=401, detail="Token is missing user subject.")
        return AuthenticatedUser(
            id=sub,
            email=claims.get("email"),
            access_token=clean_token,
            user_metadata=claims.get("user_metadata") or {},
        )

    # Authoritative fallback: verify token directly via Supabase Auth API
    try:
        key = get_supabase_anon_key() or get_supabase_service_role_key()
        client = create_client(
            url,
            key,
            options=SyncClientOptions(auto_refresh_token=False, persist_session=False),
        )
        user_res = client.auth.get_user(clean_token)
        supa_user = getattr(user_res, "user", None)
        if not supa_user or not getattr(supa_user, "id", None):
            raise HTTPException(status_code=401, detail="Invalid or expired session token.")
        return AuthenticatedUser(
            id=str(supa_user.id),
            email=getattr(supa_user, "email", None),
            access_token=clean_token,
            user_metadata=getattr(supa_user, "user_metadata", None) or {},
        )
    except HTTPException:
        raise
    except Exception as exc:
        log_sanitized_error(logger, "Supabase auth.get_user verification failed", exc)
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token.",
        )


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    """FastAPI dependency enforcing valid Supabase Bearer JWT authentication."""
    if not credentials or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in to continue.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_supabase_jwt(credentials.credentials)


require_supabase_user = get_current_user
