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
        self._delivery_lock = asyncio.Lock()
        self._universe_lock = asyncio.Lock()
        self._bse_lock = asyncio.Lock()
        self._corp_lock = asyncio.Lock()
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
        await self._reap_stale_runs()
        if self._eod_due(now) and not self._eod_lock.locked():
            asyncio.create_task(self._run_eod(now), name="sched-eod")
        if self._nse_window(now) and not self._nse_lock.locked():
            asyncio.create_task(self._run_nse(now), name="sched-nse")
        if self._mcap_due(now) and not self._yahoo_lock.locked():
            asyncio.create_task(self._run_yahoo_mcap(now), name="sched-mcap")
        if self._statements_due(now) and not self._yahoo_lock.locked():
            asyncio.create_task(self._run_yahoo_statements(now), name="sched-stmts")
        if self._delivery_window(now) and not self._delivery_lock.locked():
            asyncio.create_task(self._run_delivery(now), name="sched-delivery")
        if self._universe_due(now) and not self._universe_lock.locked():
            asyncio.create_task(self._run_universe(now), name="sched-universe")
        if self._bse_due(now) and not self._bse_lock.locked():
            asyncio.create_task(self._run_bse_results(now), name="sched-bse")
        if self._corp_due(now) and not self._corp_lock.locked():
            asyncio.create_task(self._run_corp_actions(now), name="sched-corp")

    async def _reap_stale_runs(self) -> None:
        """Mark `running` sync_runs rows whose owning process is clearly dead
        (Docker restarted from under a sleeping laptop, container OOM, etc.) as
        failed, so the age-based busy/cooling checks below and the catch-up
        gates on the weekly jobs don't stay blind to a run that never finished."""
        try:
            engine, Session = await self._sessions()
            try:
                from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository

                async with Session() as session:
                    # 360min matches the longest legitimate run (yahoo_fundamentals/
                    # statements can take hours over ~2.4k symbols) -- long enough that
                    # nothing real is still in flight, short enough that an orphaned row
                    # doesn't sit blocking catch-up for days.
                    reaped = await SqlAlchemySyncRunRepository(session).reap_stale(older_than_minutes=360)
                    if reaped:
                        await session.commit()
                        log.warning("scheduler reaped %s stale running sync_runs rows", reaped)
            finally:
                await engine.dispose()
        except Exception:
            log.exception("scheduler stale-run reap failed")

    def _eod_due(self, now: datetime) -> bool:
        cutoff = _parse_hhmm(settings.scheduler_eod_after)
        if now.weekday() < 5:
            return (now.hour, now.minute) >= (cutoff.hour, cutoff.minute)
        # Saturday morning: catch Friday if the API was down overnight
        return now.weekday() == 5 and now.hour < 12

    def _nse_window(self, now: datetime) -> bool:
        return 8 <= now.hour < 23

    def _delivery_window(self, now: datetime) -> bool:
        # Retry window after the EOD cutoff, in case sec_bhavdata_full
        # (delivery %) publishes later than the price bhavcopy.
        cutoff = _parse_hhmm(settings.scheduler_eod_after)
        return now.weekday() < 5 and (now.hour, now.minute) >= (cutoff.hour, cutoff.minute)

    def _mcap_due(self, now: datetime) -> bool:
        # Daily 06:00-22:00 IST check window; actual weekly cadence comes from
        # the "last success < 6 days ago" gate inside _run_yahoo_mcap, not from
        # this being Sunday-only. A laptop that's asleep through Sunday's slot
        # would otherwise wait a full extra week before this job is even tried.
        return 6 <= now.hour < 22

    def _universe_due(self, now: datetime) -> bool:
        # Same story as mcap: broad daily window, real cadence enforced by the
        # staleness gate inside _run_universe. The old Sunday 05:00-06:00-only
        # slot meant one missed hour of laptop-sleep = up to two weeks stale.
        return 5 <= now.hour < 22

    def _statements_due(self, now: datetime) -> bool:
        # 1st–3rd of month, 07:00–18:00 IST — recent filers only
        return now.day <= 3 and 7 <= now.hour < 18

    def _corp_due(self, now: datetime) -> bool:
        # Own daily window, own lock, own job_type -- previously this ran nested
        # inside _run_yahoo_mcap, so a Yahoo-side crash (e.g. the process getting
        # killed mid-run by a sleeping laptop) silently took corp-actions ingestion
        # down with it for the rest of the week. See _run_corp_actions.
        return 6 <= now.hour < 22

    def _bse_due(self, now: datetime) -> bool:
        # Same window as NSE detection (08:00–23:00 IST) -- earnings-day
        # speed matters: a company reporting at 9am shouldn't sit ungraded
        # on the Earnings page until that night. Actual cadence is throttled
        # inside _run_bse_results (same interval as NSE), this just bounds
        # the hours it's allowed to fire in at all.
        return 8 <= now.hour < 23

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
                    try:
                        from sqlalchemy import select

                        from app.application.services.corp_actions_service import CorpActionsService
                        from app.infrastructure.persistence.models import CorpActionModel

                        # The weekly action ingest handles all historical names.
                        # Nightly EOD only needs names crossing an ex-date in
                        # this correction window, not a 2.4M-row warehouse scan.
                        recent_action_ids = set(
                            (
                                await session.execute(
                                    select(CorpActionModel.symbol_id)
                                    .where(CorpActionModel.symbol_id.is_not(None))
                                    .where(CorpActionModel.ex_date >= from_date)
                                    .where(CorpActionModel.ex_date <= target)
                                    .distinct()
                                )
                            )
                            .scalars()
                            .all()
                        )
                        touched, updated = await CorpActionsService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            sync,
                        ).apply_factors(recent_action_ids)
                        log.info(
                            "scheduler adj_factor symbols=%s rows=%s",
                            touched,
                            updated,
                        )
                    except Exception:
                        log.exception("scheduler corp actions apply failed")
                    metrics = await DailyMetricsComputeService(
                        session=session,
                        sync_runs=sync,
                    ).compute(None)
                    log.info(
                        "scheduler metrics asof=%s scored=%s",
                        metrics.asof_date,
                        metrics.symbols_scored,
                    )
                    try:
                        from app.application.services.signal_history import append_from_metrics

                        kept = await append_from_metrics(session, metrics.asof_date)
                        log.info("scheduler signal-history rows=%s", kept)
                    except Exception:
                        log.exception("scheduler signal-history failed")
                    try:
                        from app.application.services.stock_events_service import StockEventsService

                        events = await StockEventsService(session, sync).rebuild(from_date, target)
                        log.info("scheduler stock-events rows=%s", events.rows)
                    except Exception:
                        log.exception("scheduler stock-events failed")
                    try:
                        from app.application.services.shariah_screen_service import ShariahScreenService

                        screen = await ShariahScreenService(session).rebuild()
                        log.info(
                            "scheduler shariah total=%s tasis=%s aaoifi=%s",
                            screen.total,
                            screen.tasis_compliant,
                            screen.aaoifi_compliant,
                        )
                    except Exception:
                        log.exception("scheduler shariah screen failed")
                    try:
                        from app.application.services.sector_index_service import SectorIndexService

                        sec_idx = await SectorIndexService(session, sync).build(from_date, target)
                        log.info(
                            "scheduler sector-index sessions=%s sectors=%s rows=%s",
                            sec_idx.sessions,
                            sec_idx.sectors,
                            sec_idx.rows_upserted,
                        )
                    except Exception:
                        log.exception("scheduler sector-index failed")
                    try:
                        from app.application.services.alert_service import run_eod_alerts

                        fired = await run_eod_alerts(session)
                        log.info("scheduler chart alerts fired=%s", fired)
                    except Exception:
                        log.exception("scheduler chart alerts failed")
                    try:
                        from app.application.services.script.alerts import run_all_script_alerts

                        fired = await run_all_script_alerts(session)
                        log.info("scheduler script alerts and scans fired=%s", fired)
                    except Exception:
                        log.exception("scheduler script alerts failed")
                    from app.application.services.index_ingest_service import IndexIngestService

                    # NSE often drops this download; a failure here must not skip
                    # deals, FII, delivery and F&O below.
                    try:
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
                    except Exception:
                        log.exception("scheduler indices failed")
                    try:
                        from app.application.services.market_read_service import MarketReadService

                        await MarketReadService(session).read(target)  # build and cache the market page
                        log.info("scheduler market read cached for %s", target)
                    except Exception:
                        log.exception("scheduler market read failed")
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
                    try:
                        from app.application.services.delivery_ingest_service import DeliveryIngestService

                        deliv = await DeliveryIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            sync,
                        ).ingest_range(from_date, target)
                        log.info(
                            "scheduler delivery sessions=%s rows=%s",
                            deliv.sessions,
                            deliv.rows,
                        )
                    except Exception:
                        log.exception("scheduler delivery failed")
                    try:
                        from app.application.services.fno_ingest_service import FnoIngestService

                        fno = await FnoIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            sync,
                        ).ingest_range(from_date, target)
                        log.info("scheduler fno sessions=%s rows=%s", fno.sessions, fno.rows)
                    except Exception:
                        log.exception("scheduler fno failed")
                    try:
                        from app.application.services.fno_ban_ingest_service import FnoBanIngestService

                        ban = await FnoBanIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            sync,
                        ).ingest()
                        log.info(
                            "scheduler fno-ban matched=%s banned=%s flagged=%s",
                            ban.trade_date_matched,
                            ban.banned,
                            ban.flagged,
                        )
                    except Exception:
                        log.exception("scheduler fno-ban failed")
                    try:
                        from app.core.cache import flush_desk_cache

                        await flush_desk_cache()
                    except Exception:
                        log.exception("scheduler desk cache flush failed")
            except Exception:
                log.exception("scheduler EOD failed")
            finally:
                await engine.dispose()

    async def _run_universe(self, now: datetime) -> None:
        """Weekly: sync `symbols` against NSE's live EQUITY_L.csv.

        New listings get added, delisted names get is_active=False (history
        kept, just excluded from default screens/scans). This is the fix for
        two related gaps: new IPOs never appearing on their own, and stale
        universe rows causing symbol_id resolution misses elsewhere (deals,
        docs, corp actions).
        """
        async with self._universe_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "nse_universe")
                if self._busy_or_cooling(latest, now, fail_minutes=60, run_hours=1):
                    return
                finished = _aware(latest.finished_at) if latest else None
                if (
                    latest
                    and latest.status == SyncJobStatus.SUCCESS.value
                    and finished
                    and now - finished.astimezone(IST) < timedelta(days=6)
                ):
                    return

                from app.application.services.universe_sync_service import UniverseSyncService
                from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository

                async with Session() as session:
                    result = await UniverseSyncService(
                        session, SqlAlchemySyncRunRepository(session)
                    ).sync()
                    log.info(
                        "scheduler universe live=%s added=%s deactivated=%s reactivated=%s",
                        result.live_count,
                        result.added,
                        result.deactivated,
                        result.reactivated,
                    )
            except Exception:
                log.exception("scheduler universe sync failed")
            finally:
                await engine.dispose()

    async def _run_delivery(self, now: datetime) -> None:
        """Safety-net retry: only touches today's delivery row if it's still missing.

        Runs independently of `eod_prices`'s single-shot gate so a late
        sec_bhavdata_full publish (after the price bhavcopy is already in)
        doesn't strand Movers Deliv% at `—` until the next night.
        """
        async with self._delivery_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "nse_delivery")
                if self._busy_or_cooling(latest, now, fail_minutes=15, run_hours=1):
                    return
                started = _aware(latest.started_at) if latest else None
                gap = timedelta(minutes=20)
                if started and now - started.astimezone(IST) < gap:
                    return

                target = _session_date(now)
                from sqlalchemy import func, select

                from app.infrastructure.persistence.models import DailyPriceModel

                async with Session() as session:
                    has_target = await session.scalar(
                        select(func.count())
                        .select_from(DailyPriceModel)
                        .where(DailyPriceModel.trading_date == target)
                        .where(DailyPriceModel.delivery_pct.isnot(None))
                    )
                    if has_target:
                        return

                    from app.application.services.delivery_ingest_service import DeliveryIngestService
                    from app.infrastructure.persistence.repositories import (
                        SqlAlchemySymbolRepository,
                        SqlAlchemySyncRunRepository,
                    )

                    sync = SqlAlchemySyncRunRepository(session)
                    deliv = await DeliveryIngestService(
                        session,
                        SqlAlchemySymbolRepository(session),
                        sync,
                    ).ingest_range(target, target)
                    log.info(
                        "scheduler delivery retry target=%s sessions=%s rows=%s",
                        target,
                        deliv.sessions,
                        deliv.rows,
                    )
            except Exception:
                log.exception("scheduler delivery retry failed")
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
                    # Own try block: a catalyst failure must not stop the other filings jobs.
                    try:
                        from app.application.services.catalysts import CatalystIngestService

                        cats = await CatalystIngestService(
                            session, SqlAlchemySyncRunRepository(session)
                        ).ingest(since)
                        log.info("scheduler catalysts listed=%s kept=%s", cats.listed, cats.kept)
                    except Exception:
                        log.exception("scheduler catalysts failed")
                    try:
                        from app.application.services.news import NewsIngestService

                        news = await NewsIngestService(
                            session, SqlAlchemySyncRunRepository(session)
                        ).ingest()
                        log.info(
                            "scheduler news fetched=%s new=%s matched=%s failed_feeds=%s",
                            news.fetched, news.new, news.matched, ",".join(news.failed_feeds) or "-",
                        )
                    except Exception:
                        log.exception("scheduler news failed")
                    # Own try block: read a few new concall transcripts each poll.
                    try:
                        from app.application.services.concall_service import read_transcripts

                        n_read, n_good = await read_transcripts(session, since - timedelta(days=14), limit=5)
                        if n_read:
                            log.info("scheduler transcripts read=%s with_highlights=%s", n_read, n_good)
                    except Exception:
                        await session.rollback()
                        log.exception("scheduler transcripts failed")
                    try:
                        from app.application.services.catalysts import fill_order_values_from_news

                        from app.application.services.catalysts import fill_order_values_from_pdfs

                        week = since - timedelta(days=7)
                        read, valued = await fill_order_values_from_pdfs(session, week, limit=10)
                        filled = await fill_order_values_from_news(session, week)
                        if read or filled:
                            log.info(
                                "scheduler order values pdfs=%s valued=%s headlines=%s", read, valued, filled
                            )
                    except Exception:
                        await session.rollback()
                        log.exception("scheduler order values failed")
                    try:
                        from app.application.services.shp_ingest_service import ShpIngestService

                        shp = await ShpIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            SqlAlchemySyncRunRepository(session),
                        ).ingest(since=since)
                        log.info(
                            "scheduler SHP listed=%s candidates=%s upserted=%s fail=%s",
                            shp.listed,
                            shp.candidates,
                            shp.upserted,
                            shp.failed,
                        )
                    except Exception:
                        log.exception("scheduler SHP failed")
                    try:
                        from app.application.services.board_meeting_ingest_service import (
                            BoardMeetingIngestService,
                        )

                        bm = await BoardMeetingIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            SqlAlchemySyncRunRepository(session),
                        ).ingest(now.date(), now.date() + timedelta(days=45))
                        log.info(
                            "scheduler board-meetings fetched=%s matched=%s upserted=%s",
                            bm.fetched,
                            bm.matched,
                            bm.upserted,
                        )
                    except Exception:
                        log.exception("scheduler board-meetings failed")
                    try:
                        from app.application.services.bse_result_calendar_service import (
                            BseResultCalendarService,
                        )

                        bse_cal = await BseResultCalendarService(
                            session,
                            SqlAlchemySymbolRepository(session),
                        ).ingest(now.date(), now.date() + timedelta(days=45))
                        log.info(
                            "scheduler BSE result-calendar fetched=%s matched=%s upserted=%s",
                            bse_cal.fetched,
                            bse_cal.matched,
                            bse_cal.upserted,
                        )
                    except Exception:
                        log.exception("scheduler BSE result-calendar failed")
                    try:
                        from app.application.services.insider_trading_service import (
                            InsiderTradingIngestService,
                        )

                        it = await InsiderTradingIngestService(
                            session,
                            SqlAlchemySymbolRepository(session),
                            SqlAlchemySyncRunRepository(session),
                        ).ingest(since, now.date())
                        log.info(
                            "scheduler insider-trading fetched=%s matched=%s upserted=%s",
                            it.fetched,
                            it.matched,
                            it.upserted,
                        )
                    except Exception:
                        log.exception("scheduler insider-trading failed")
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
                    try:
                        from app.application.services.mcap_audit_service import McapAuditService

                        audit = await McapAuditService(
                            session, SqlAlchemySyncRunRepository(session)
                        ).run()
                        log.info(
                            "scheduler mcap audit checked=%s flagged=%s",
                            audit.checked,
                            audit.flagged,
                        )
                    except Exception:
                        log.exception("scheduler mcap audit failed")
            except Exception:
                log.exception("scheduler Yahoo mcap failed")
            finally:
                await engine.dispose()

    async def _run_corp_actions(self, now: datetime) -> None:
        """Splits/bonuses/rights/dividends -> adj_factor. Runs on its own lock and
        job_type (decoupled from yahoo_fundamentals, see _corp_due) so a crash on
        the Yahoo side can no longer take this down with it for a week."""
        async with self._corp_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "corp_actions")
                if self._busy_or_cooling(latest, now, fail_minutes=60, run_hours=2):
                    return
                finished = _aware(latest.finished_at) if latest else None
                if (
                    latest
                    and latest.status == SyncJobStatus.SUCCESS.value
                    and finished
                    and now - finished.astimezone(IST) < timedelta(days=6)
                ):
                    return

                from app.application.services.corp_actions_service import CorpActionsService
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )

                log.info("scheduler corp actions (weekly, decoupled from yahoo mcap)")
                async with Session() as session:
                    ca = await CorpActionsService(
                        session,
                        SqlAlchemySymbolRepository(session),
                        SqlAlchemySyncRunRepository(session),
                    ).ingest(from_year=date.today().year - 1)
                    log.info(
                        "scheduler corp actions actions=%s touched=%s rows=%s",
                        ca.actions,
                        ca.symbols_touched,
                        ca.rows_updated,
                    )
            except Exception:
                log.exception("scheduler corp actions failed")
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
                    and now - finished.astimezone(IST) < timedelta(hours=20)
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
                    # Daily, and only companies whose filed quarter has no numbers
                    # yet: results reach Yahoo a few days after the filing, and the
                    # list empties as they arrive.
                    symbols = await SqlAlchemyNseFilingRepository(session).symbols_missing_quarter(
                        now.date() - timedelta(days=45)
                    )
                if not symbols:
                    log.info("scheduler statements catch-up: every recent filer has its quarter")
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

    async def _run_bse_results(self, now: datetime) -> None:
        async with self._bse_lock:
            engine, Session = await self._sessions()
            try:
                latest = await self._latest(Session, "bse_results")
                # A failed run means BSE refused the requests; wait hours, not minutes.
                if self._busy_or_cooling(latest, now, fail_minutes=360, run_hours=1):
                    return
                started = _aware(latest.started_at) if latest else None
                # Same cadence as NSE detection -- earnings-day speed matters,
                # a company reporting at 9am should be graded on the Earnings
                # page within ~15min, not by that night.
                gap = timedelta(minutes=max(5, settings.scheduler_nse_interval_minutes))
                if started and now - started.astimezone(IST) < gap:
                    return

                from app.application.services.bse_results_service import BseResultsService
                from app.infrastructure.persistence.repositories import (
                    SqlAlchemyFundamentalsPeriodRepository,
                    SqlAlchemyNseFilingRepository,
                    SqlAlchemySymbolRepository,
                    SqlAlchemySyncRunRepository,
                )

                # Only symbols that filed since our own last successful run --
                # a day-granular rescan every ~15min would redo the same day's
                # filers over and over. First-ever run has no prior success,
                # so fall back to a 2-day window.
                finished = _aware(latest.finished_at) if latest and latest.status == SyncJobStatus.SUCCESS.value else None
                since = finished.astimezone(IST) if finished else now - timedelta(days=2)
                async with Session() as session:
                    symbols = await SqlAlchemyNseFilingRepository(session).symbols_since_ts(since)
                if not symbols:
                    log.info("scheduler BSE results: no new filers since %s", since)
                    return

                log.info("scheduler BSE results new-since=%s n=%s", since, len(symbols))
                async with Session() as session:
                    result = await BseResultsService(
                        session=session,
                        symbols=SqlAlchemySymbolRepository(session),
                        periods=SqlAlchemyFundamentalsPeriodRepository(session),
                        sync_runs=SqlAlchemySyncRunRepository(session),
                        delay_s=0.4,
                        on_progress=lambda m: log.info("%s", m),
                    ).refresh(only=symbols)
                    log.info(
                        "scheduler BSE results ok=%s periods=%s not_found=%s fail=%s",
                        result.symbols_ok,
                        result.periods_upserted,
                        result.not_found,
                        result.failed,
                    )
            except Exception:
                log.exception("scheduler BSE results failed")
            finally:
                await engine.dispose()
