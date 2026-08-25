"""JSON response cache on Redis. No-ops when REDIS_URL is empty or Redis is down.

EOD tape does not change intra-day. We keep keys until the next successful
scan (flush) with a long safety TTL so a missed flush still expires.
"""

from __future__ import annotations

import asyncio
import logging
from typing import TypeVar

from pydantic import BaseModel

from app.core.redis import get_redis

log = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

DESK_PREFIX = "aether:v1:"
# Safety net only — real refresh is flush_desk_cache() after EOD ingest.
DESK_TTL_SEC = 60 * 60 * 36
_REDIS_WAIT = 1.0


async def cache_get(key: str, model: type[T]) -> T | None:
    redis = get_redis()
    if redis is None:
        return None
    try:
        raw = await asyncio.wait_for(redis.get(key), timeout=_REDIS_WAIT)
    except Exception:
        log.warning("redis get failed", extra={"key": key})
        return None
    if not raw:
        return None
    try:
        return model.model_validate_json(raw)
    except Exception:
        log.warning("redis cache decode failed", extra={"key": key})
        return None


async def cache_set(key: str, payload: BaseModel, ttl: int = DESK_TTL_SEC) -> None:
    redis = get_redis()
    if redis is None:
        return
    try:
        await asyncio.wait_for(redis.set(key, payload.model_dump_json(), ex=ttl), timeout=_REDIS_WAIT)
    except Exception:
        log.warning("redis set failed", extra={"key": key})


async def cached(key: str, model: type[T], compute) -> T:
    hit = await cache_get(key, model)
    if hit is not None:
        return hit
    payload = await compute()
    await cache_set(key, payload)
    return payload


async def flush_desk_cache(*, raise_on_error: bool = False) -> int:
    """Drop all desk GET keys after a successful EOD scan (or on API boot --
    see main.py's lifespan). Fails open (logs, returns partial count) by
    default since most callers run mid-request-cycle and a Redis hiccup must
    never take the desk down; pass raise_on_error=True for callers that
    actually need to know it failed in order to retry (startup flush, where
    a swallowed failure means stale cached data silently outlives a deploy)."""
    redis = get_redis()
    if redis is None:
        return 0
    n = 0
    try:
        async for key in redis.scan_iter(match=f"{DESK_PREFIX}*", count=200):
            await redis.delete(key)
            n += 1
    except Exception:
        log.warning("redis desk flush failed")
        if raise_on_error:
            raise
        return n
    log.info("flushed %s desk cache keys", n)
    return n
