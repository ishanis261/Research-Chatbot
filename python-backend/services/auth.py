from fastapi import Header, HTTPException
from services.security import AuthenticatedSupabaseUser, verify_supabase_access_token


async def require_supabase_user(
    authorization: str | None = Header(default=None),
) -> AuthenticatedSupabaseUser:
    if not authorization:
        raise HTTPException(status_code=401, detail="Authentication required.")

    scheme, _, token = authorization.strip().partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="A valid bearer token is required.")

    try:
        return verify_supabase_access_token(token)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
