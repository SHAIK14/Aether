"""Clerk session verification — JWT signature check against Clerk's JWKS.

No Clerk SDK on the backend: Clerk issues standard RS256 JWTs, so this is
plain JWKS verification via PyJWT. `PyJWKClient` handles fetching + caching
+ picking the right key by `kid` for us.
"""

from __future__ import annotations

import time
from functools import lru_cache

import jwt
from fastapi import Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.api_key_service import ApiKeyRecord, ApiKeyService
from app.core.config import settings
from app.core.database import get_db_session
from app.core.redis import get_redis


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(settings.clerk_jwks_url, cache_keys=True, lifespan=3600)


def verify_session_token(token: str) -> str:
    """Clerk session JWT → user id. Raises HTTPException 401/503."""
    if not settings.clerk_jwks_url:
        raise HTTPException(status_code=503, detail="Auth not configured")
    try:
        signing_key = _jwks_client().get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            options={"verify_aud": False},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail=f"Invalid session: {exc}") from None
    sub = claims.get("sub")
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid session: no subject")
    return sub


async def get_current_user_id(authorization: str | None = Header(default=None)) -> str:
    """FastAPI dependency — 401s unless a valid Clerk session JWT is present."""
    if not settings.clerk_jwks_url:
        raise HTTPException(status_code=503, detail="Auth not configured")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    return verify_session_token(authorization.split(" ", 1)[1].strip())


async def optional_admin(authorization: str | None = Header(default=None)) -> bool:
    """True when the request carries a valid admin session; never raises."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return False
    try:
        return verify_session_token(authorization.split(" ", 1)[1].strip()) in settings.admin_user_id_set
    except HTTPException:
        return False


async def require_admin(user_id: str = Depends(get_current_user_id)) -> str:
    """Signed in AND on the admin allowlist — not just 'any authenticated user'."""
    if user_id not in settings.admin_user_id_set:
        raise HTTPException(status_code=403, detail="Not an admin")
    return user_id


async def require_api_key(
    x_api_key: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> ApiKeyRecord:
    """External/MCP consumers — a hashed, revocable, per-key-rate-limited
    key, NOT a Clerk session. See ApiKeyService for why these are separate."""
    if not x_api_key:
        raise HTTPException(status_code=401, detail="Missing X-API-Key header")
    record = await ApiKeyService(session).validate(x_api_key)
    if record is None:
        raise HTTPException(status_code=401, detail="Invalid or revoked API key")

    redis = get_redis()
    if redis is not None:
        window = int(time.time() // 60)
        rl_key = f"ratelimit:apikey:{record.id}:{window}"
        count = await redis.incr(rl_key)
        if count == 1:
            await redis.expire(rl_key, 60)
        if count > record.rate_limit_per_minute:
            raise HTTPException(status_code=429, detail="API key rate limit exceeded")

    return record
