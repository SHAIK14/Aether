"""Shared async Redis client. Rate limiting + desk GET cache.

Standard Redis protocol, not an Upstash-specific SDK — works against Upstash's
Redis-compatible endpoint (rediss://...) or a self-hosted container the same way.
"""

from __future__ import annotations

from functools import lru_cache

import redis.asyncio as redis

from app.core.config import settings


@lru_cache
def get_redis() -> redis.Redis | None:
    if not settings.redis_configured:
        return None
    # Short timeouts: a hung Upstash TLS handshake must not stall the desk.
    return redis.from_url(
        settings.cleaned_redis_url,
        decode_responses=True,
        socket_connect_timeout=1.0,
        socket_timeout=1.0,
        retry_on_timeout=False,
    )
