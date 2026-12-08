import asyncio
import logging
from contextlib import AsyncExitStack, asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.health import router as health_router
from app.api.v1.chart_routes import router as chart_router
from app.api.v1.insight_routes import router as insight_router
from app.api.v1.script_routes import router as script_router
from app.api.v1.options_routes import router as options_router
from app.api.v1.news_routes import router as news_router
from app.api.v1.datapanel_routes import router as datapanel_router
from app.api.v1.market_routes import router as market_router
from app.api.v1.results_routes import router as results_router
from app.api.v1.ipo_routes import router as ipo_router
from app.api.v1.concall_routes import router as concall_router
from app.api.v1.router import router as v1_router
from app.core.config import settings
from app.core.logging import configure_logging
from app.core.rate_limit import RateLimitMiddleware
from app.core.redis import get_redis
from app.mcp_server import McpAuthMiddleware, mcp

logger = logging.getLogger(__name__)

mcp_app = mcp.streamable_http_app()


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    # Flush the desk cache on every boot -- ties invalidation to the one event
    # that actually invalidates it (new code deployed = process restarted)
    # instead of a human remembering to flush by hand. A response schema can
    # gain new Optional fields, an old cached JSON blob still validates fine
    # against the new model (missing keys just default to None), and the
    # deploy silently serves stale/incomplete data with no error anywhere --
    # exactly what happened on 2026-08-20 with the sector-overview rollout.
    #
    # get_redis()'s socket_connect_timeout is a deliberately tight 1s so a
    # hung Upstash handshake never stalls a live request -- correct there,
    # but too tight for literally the first outbound connection the process
    # makes (DNS + TLS still settling right at cold boot). Retry a few times
    # with backoff here rather than loosening that global timeout.
    for attempt in range(4):
        try:
            from app.core.cache import flush_desk_cache

            await flush_desk_cache(raise_on_error=True)
            break
        except Exception:
            if attempt == 3:
                logger.exception("startup desk cache flush failed after retries")
            else:
                await asyncio.sleep(1.5 * (attempt + 1))
    task = None
    sched = None
    if settings.scheduler_enabled:
        from app.application.scheduler import DeskScheduler

        sched = DeskScheduler()
        task = asyncio.create_task(sched.run_forever(), name="desk-scheduler")
    news_task = None
    news = None
    if settings.scheduler_enabled and settings.news_engine_enabled:
        from app.news_plugs import runner as news_runner

        news = news_runner.start()
        news_task = asyncio.create_task(news.run_forever(), name="news-engine")
    async with AsyncExitStack() as stack:
        # The MCP sub-app owns its own session-manager lifespan (needed for
        # the streamable-HTTP transport) -- Starlette's Mount does not start
        # a mounted app's lifespan automatically, so it has to be entered
        # explicitly here, nested inside our own.
        await stack.enter_async_context(mcp_app.router.lifespan_context(mcp_app))
        yield
    if news is not None:
        news.stop()
    if news_task is not None:
        news_task.cancel()
    if sched is not None:
        sched.stop()
    if task is not None:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    redis = get_redis()
    if redis is not None:
        await redis.aclose()


app = FastAPI(
    title="Aether API",
    description="India market intelligence — production API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(RateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_DESK_CACHE_PREFIXES = (
    "/api/v1/analytics/",
    "/api/v1/indices",
    "/api/v1/deals",
    "/api/v1/flows",
    "/api/v1/earnings/calendar",
)


@app.middleware("http")
async def eod_cache_headers(request: Request, call_next):
    response = await call_next(request)
    if request.method == "GET" and any(request.url.path.startswith(p) for p in _DESK_CACHE_PREFIXES):
        response.headers["Cache-Control"] = "public, max-age=86400, stale-while-revalidate=3600"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


app.include_router(health_router)
app.include_router(v1_router)
app.include_router(chart_router)
app.include_router(insight_router)
app.include_router(script_router)
app.include_router(options_router)
app.include_router(news_router)
app.include_router(datapanel_router)
app.include_router(market_router)
app.include_router(results_router)
app.include_router(ipo_router)
app.include_router(concall_router)
app.mount("/mcp", McpAuthMiddleware(mcp_app))
