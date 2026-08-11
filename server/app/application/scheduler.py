"""In-process desk jobs: EOD after ~19:30 IST, NSE filings on a short poll.

Lives in the API process (lifespan). Not a system crontab. Manual scripts
and the Earnings “Pull filings” button still work.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.domain.entities import SyncJobStatus

log = logging.getLogger("uvicorn.error")

IST = timezone(timedelta(hours=5, minutes=30))


def _parse_hhmm(raw: str) -> time:
    hh, mm = raw.strip().split(":")
    return time(int(hh), int(mm))


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _session_date(now: datetime) -> date:
    """Trading date the nightly EOD job is responsible for."""
    d = now.date()
    if now.weekday() >= 5:
        return d - timedelta(days=now.weekday() - 4)
    return d


class DeskScheduler:
    def __init__(self) -> None:
        self._eod_lock = asyncio.Lock()
        self._nse_lock = asyncio.Lock()
        self._yahoo_lock = asyncio.Lock()
        self._stop = asyncio.Event()

    async def run_forever(self) -> None:
        await asyncio.sleep(12)
        log.info(
            "scheduler on  eod_after=%s IST  nse_every=%sm",
            settings.scheduler_eod_after,
            settings.scheduler_nse_interval_minutes,
        )
        while not self._stop.is_set():
            try:
                await self.tick()
            except Exception:
                log.exception("scheduler tick failed")
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=60)
            except TimeoutError:
                pass

    def stop(self) -> None:
        self._stop.set()

    async def tick(self) -> None:
        now = datetime.now(IST)
        if self._eod_due(now) and not self._eod_lock.locked():
            asyncio.create_task(self._run_eod(now), name="sched-eod")
        if self._nse_window(now) and not self._nse_lock.locked():
            asyncio.create_task(self._run_nse(now), name="sched-nse")
        if self._mcap_due(now) and not self._yahoo_lock.locked():
            asyncio.create_task(self._run_yahoo_mcap(now), name="sched-mcap")
        if self._statements_due(now) and not self._yahoo_lock.locked():
            asyncio.create_task(self._run_yahoo_statements(now), name="sched-stmts")

    def _eod_due(self, now: datetime) -> bool:
        cutoff = _parse_hhmm(settings.scheduler_eod_after)
        if now.weekday() < 5:
            return (now.hour, now.minute) >= (cutoff.hour, cutoff.minute)
        # Saturday morning: catch Friday if the API was down overnight
        return now.weekday() == 5 and now.hour < 12

    def _nse_window(self, now: datetime) -> bool:
        return 8 <= now.hour < 23

    def _mcap_due(self, now: datetime) -> bool:
        # Sunday 06:00–18:00 IST
        return now.weekday() == 6 and 6 <= now.hour < 18

    def _statements_due(self, now: datetime) -> bool:
        # 1st–3rd of month, 07:00–18:00 IST — recent filers only
        return now.day <= 3 and 7 <= now.hour < 18

    def _busy_or_cooling(self, latest, now: datetime, *, fail_minutes: int, run_hours: int) -> bool:
        if not latest:
            return False
        started = _aware(latest.started_at)
        age = (now - started.astimezone(IST)) if started else timedelta.max
        if latest.status == SyncJobStatus.RUNNING.value and age < timedelta(hours=run_hours):
            return True
        if latest.status == SyncJobStatus.FAILED.value and age < timedelta(minutes=fail_minutes):
            return True
        return False

    async def _sessions(self):
        engine = create_async_engine(settings.database_url, echo=False)
        Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        return engine, Session

    async def _latest(self, Session, job_type: str):
        from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository

        async with Session() as session:
            return await SqlAlchemySyncRunRepository(session).get_latest(job_type)

    async def _run_eod(self, now: datetime) -> None:
        async with self._eod_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "eod_prices")
                if self._busy_or_cooling(latest, now, fail_minutes=30, run_hours=2):
                    return
                target = _session_date(now)
                cutoff = datetime.combine(target, _parse_hhmm(settings.scheduler_eod_after), tzinfo=IST)
                finished = _aware(latest.finished_at) if latest else None
                if (
                    latest
                    and latest.status == SyncJobStatus.SUCCESS.value
                    and finished
                    and finished.astimezone(IST) >= cutoff
                ):
                    return

                from app.application.services.daily_metrics_service import DailyMetricsComputeService
                from app.application.services.dual_eod_ingest_service import DualEodIngestService
                from app.infrastructure.nse.udiff import NseUdiffClient
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemyDailyPriceRepository,
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )
                from app.infrastructure.tej.client import TejMarketsClient

                from_date = target - timedelta(days=5)
                log.info("scheduler EOD %s → %s", from_date, target)
                async with Session() as session:
                    sync = SqlAlchemySyncRunRepository(session)
                    result = await DualEodIngestService(
                        SqlAlchemySymbolRepository(session),
                        SqlAlchemyDailyPriceRepository(session),
                        sync,
                        session,
                        nse=NseUdiffClient(),
                        tej=TejMarketsClient(),
                    ).ingest_range(from_date, target)
                    log.info(
                        "scheduler EOD done candles=%s nse=%s tej=%s",
                        result.candles_upserted,
                        result.sessions_nse,
                        result.sessions_tej_fallback,
                    )
                    metrics = await DailyMetricsComputeService(
                        session=session,
                        sync_runs=sync,
                    ).compute(None)
                    log.info(
                        "scheduler metrics asof=%s scored=%s",
                        metrics.asof_date,
                        metrics.symbols_scored,
                    )
                    from app.application.services.index_ingest_service import IndexIngestService

                    idx = await IndexIngestService(
                        session,
                        SqlAlchemySymbolRepository(session),
                        sync,
                    ).ingest(from_date, target, members=True)
                    log.info(
                        "scheduler indices sessions=%s closes=%s members=%s",
                        idx.sessions,
                        idx.closes,
                        idx.members,
                    )
                    from app.application.services.fii_flow_service import FiiFlowService
                    from app.application.services.nse_deals_service import NseDealsService

                    try:
                        deals = await NseDealsService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            sync,
                        ).ingest()
                        log.info("scheduler deals upserted=%s asof=%s", deals.upserted, deals.asof)
                    except Exception:
                        log.exception("scheduler deals failed")
                    try:
                        flows = await FiiFlowService(session, sync).ingest()
                        log.info("scheduler fii upserted=%s asof=%s", flows.upserted, flows.asof)
                    except Exception:
                        log.exception("scheduler fii failed")
            except Exception:
                log.exception("scheduler EOD failed")
            finally:
                await engine.dispose()

    async def _run_nse(self, now: datetime) -> None:
        async with self._nse_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "nse_results")
                if self._busy_or_cooling(latest, now, fail_minutes=10, run_hours=1):
                    return
                started = _aware(latest.started_at) if latest else None
                gap = timedelta(minutes=max(5, settings.scheduler_nse_interval_minutes))
                if started and now - started.astimezone(IST) < gap:
                    return

                from app.application.services.nse_results_service import NseResultsService
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemyFundamentalsPeriodRepository,
                    SqlAlchemyNseFilingRepository,
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )

                since = now.date() - timedelta(days=2)
                log.info("scheduler NSE filings since=%s", since)
                async with Session() as session:
                    result = await NseResultsService(
                        session=session,
                        symbols=SqlAlchemySymbolRepository(session),
                        periods=SqlAlchemyFundamentalsPeriodRepository(session),
                        filings=SqlAlchemyNseFilingRepository(session),
                        sync_runs=SqlAlchemySyncRunRepository(session),
                        on_progress=lambda m: log.info("%s", m),
                    ).ingest(since=since)
                    log.info(
                        "scheduler NSE listed=%s new=%s saved=%s fail=%s",
                        result.listed,
                        result.new_filings,
                        result.upserted,
                        result.failed,
                    )
                    try:
                        from app.application.services.nse_documents_service import NseDocumentsService

                        docs = await NseDocumentsService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            SqlAlchemySyncRunRepository(session),
                            pdf_limit=8,
                        ).ingest(since=since)
                        log.info(
                            "scheduler docs listed=%s upserted=%s joins=%s",
                            docs.listed,
                            docs.upserted,
                            docs.joins,
                        )
                    except Exception:
                        log.exception("scheduler docs failed")
            except Exception:
                log.exception("scheduler NSE failed")
            finally:
                await engine.dispose()

    async def _run_yahoo_mcap(self, now: datetime) -> None:
        async with self._yahoo_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "yahoo_fundamentals")
                if self._busy_or_cooling(latest, now, fail_minutes=60, run_hours=6):
                    return
                finished = _aware(latest.finished_at) if latest else None
                if (
                    latest
                    and latest.status == SyncJobStatus.SUCCESS.value
                    and finished
                    and now - finished.astimezone(IST) < timedelta(days=6)
                ):
                    return

                from app.application.services.yahoo_fundamentals_service import YahooFundamentalsService
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemySymbolMetaRepository,
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )

                log.info("scheduler Yahoo mcap (weekly, no resume)")
                async with Session() as session:
                    result = await YahooFundamentalsService(
                        session=session,
                        symbols=SqlAlchemySymbolRepository(session),
                        meta=SqlAlchemySymbolMetaRepository(session),
                        sync_runs=SqlAlchemySyncRunRepository(session),
                        delay_s=0.35,
                        on_progress=lambda m: log.info("%s", m),
                    ).refresh(resume=False)
                    log.info(
                        "scheduler mcap attempted=%s mcap=%s fail=%s",
                        result.attempted,
                        result.with_mcap,
                        result.failed,
                    )
            except Exception:
                log.exception("scheduler Yahoo mcap failed")
            finally:
                await engine.dispose()

    async def _run_yahoo_statements(self, now: datetime) -> None:
        async with self._yahoo_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "yahoo_statements")
                if self._busy_or_cooling(latest, now, fail_minutes=60, run_hours=6):
                    return
                finished = _aware(latest.finished_at) if latest else None
                if (
                    latest
                    and latest.status == SyncJobStatus.SUCCESS.value
                    and finished
                    and now - finished.astimezone(IST) < timedelta(days=20)
                ):
                    return

                from app.application.services.yahoo_statements_service import YahooStatementsService
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemyFundamentalsPeriodRepository,
                    SqlAlchemyNseFilingRepository,
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )

                async with Session() as session:
                    symbols = await SqlAlchemyNseFilingRepository(session).symbols_since(
                        now.date() - timedelta(days=45)
                    )
                if not symbols:
                    log.info("scheduler statements catch-up: no recent filers")
                    return

                log.info("scheduler Yahoo statements catch-up n=%s", len(symbols))
                async with Session() as session:
                    result = await YahooStatementsService(
                        session=session,
                        symbols=SqlAlchemySymbolRepository(session),
                        periods=SqlAlchemyFundamentalsPeriodRepository(session),
                        sync_runs=SqlAlchemySyncRunRepository(session),
                        delay_s=0.5,
                        on_progress=lambda m: log.info("%s", m),
                    ).refresh(only=symbols, resume=False)
                    log.info(
                        "scheduler statements ok=%s periods=%s fail=%s",
                        result.symbols_ok,
                        result.periods_upserted,
                        result.failed,
                    )
            except Exception:
                log.exception("scheduler Yahoo statements failed")
            finally:
                await engine.dispose()
