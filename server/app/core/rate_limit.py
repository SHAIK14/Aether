"""Per-IP fixed-window rate limiting. Abuse protection, not the auth boundary.

Fails open: if Redis is unset or unreachable, requests pass through uncounted
rather than the API going down because Redis hiccuped.
"""

from __future__ import annotations

import asyncio
import logging
import time

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.core.config import settings
from app.core.redis import get_redis

logger = logging.getLogger(__name__)

_EXEMPT_PREFIXES = ("/health",)


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        redis = get_redis()
        if redis is None or request.url.path.startswith(_EXEMPT_PREFIXES):
            return await call_next(request)

        window = int(time.time() // 60)
        read = request.method in ("GET", "HEAD", "OPTIONS")
        key = f"ratelimit:{'r' if read else 'w'}:{_client_ip(request)}:{window}"
        limit = settings.rate_limit_read_per_minute if read else settings.rate_limit_per_minute
        try:
            count = await asyncio.wait_for(redis.incr(key), timeout=1.0)
            if count == 1:
                await asyncio.wait_for(redis.expire(key, 60), timeout=1.0)
        except Exception as exc:  # noqa: BLE001 — Redis hiccup must not take the API down
            logger.warning("rate limit check failed, allowing request: %s", exc)
            return await call_next(request)

        remaining = max(0, limit - count)
        if count > limit:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Try again shortly."},
                headers={
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                    "Retry-After": str(60 - int(time.time() % 60)),
                },
            )

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
