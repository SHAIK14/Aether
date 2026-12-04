"""Source plugs over Aether's existing tables (docs/NEWS_ENGINE.md §2: wrap, don't
rewrite). The existing ingest jobs keep filling their tables; these read them.

Ids match the live sources where they describe the same thing (an NSE filing's
seq_id, a headline's link hash), so history and live never double up.

Each source has an async fetch(session, since) and a lookback; the pipeline drops
items it has already stored."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from news_engine.clock import IST
from news_engine.model import PRIMARY, SECONDARY, RawItem

_RESULTS = re.compile(r"financial results?|\bresults\b|quarter(?:ly)? (?:ended|results)|un-?audited|audited", re.I)


def _at(d, hh: int = 18, mm: int = 0) -> datetime:
    return datetime.combine(d, time(hh, mm), tzinfo=IST)


def _f(v) -> float | None:
    return float(v) if v is not None else None


@dataclass
class DbSource:
    name: str
    family: str
    trust: str
    interval_s: int
    fast_interval_s: int
    lookback: timedelta

    async def fetch(self, session: AsyncSession, since: datetime, until: datetime | None = None, *, backfilled: bool = False) -> list[RawItem]:
        raise NotImplementedError

    def poll(self, since):  # the Source protocol; DB sources are fetched async by the runner
        raise RuntimeError("use fetch()")


class CatalystHistory(DbSource):
    """NSE announcements already tagged by catalysts.py (2020 onward). The id is
    NSE's seq_id, the same id the live NSE source uses."""

    async def fetch(self, session, since, until=None, *, backfilled=True):
        rows = (
            await session.execute(
                text(
                    "SELECT id, symbol_id, event_at, event_date, nse_desc, title, url, value_cr FROM catalysts "
                    "WHERE event_date >= :a AND (CAST(:b AS date) IS NULL OR event_date <= :b) ORDER BY event_at"
                ),
                {"a": since.date(), "b": until.date() if until else None},
            )
        ).all()
        out = []
        for r in rows:
            when = r.event_at or _at(r.event_date, 12)
            out.append(RawItem(
                source="nse_ann", native_id=str(r.id), published_at=when, seen_at=when, title="", body=r.title or "",
                category=r.nse_desc or "", url=r.url, kind="filing", family="nse", trust=PRIMARY,
                hints={"entity": str(r.symbol_id)}, data={"amount_cr": float(r.value_cr)} if r.value_cr is not None else {},
                backfilled=backfilled,
            ))
        return out


class DocumentFilings(DbSource):
    """Concall transcripts, audio, notices and presentations (corp_documents), which
    catalysts.py does not keep. Same seq_id as the live NSE announcement."""

    KIND = {"transcript": ("concall", "Transcript"), "audio": ("concall", "Audio recording of the earnings call"), "ppt": ("presentation", "Investor presentation"), "concall": ("analyst_meet", "Earnings call notice")}

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    "SELECT id, symbol, symbol_id, broadcast_at, kind, title, nse_url, seq_id FROM corp_documents "
                    "WHERE broadcast_at >= :a AND (CAST(:b AS timestamptz) IS NULL OR broadcast_at <= :b) AND symbol_id IS NOT NULL"
                ),
                {"a": since, "b": until},
            )
        ).all()
        out = []
        for r in rows:
            typ, label = self.KIND.get(r.kind, ("other", r.kind))
            native = str(r.seq_id) if r.seq_id else f"doc:{r.id}"
            out.append(RawItem(
                source="nse_ann", native_id=native, published_at=r.broadcast_at, seen_at=r.broadcast_at if backfilled else datetime.now(IST),
                title=f"{label}: {r.title}"[:400], body=r.title or "", category="", url=r.nse_url, kind="data", family="nse", trust=PRIMARY,
                hints={"entity": str(r.symbol_id)}, data={"type": typ, "doc_kind": r.kind}, backfilled=backfilled,
            ))
        return out


class InsiderTrades(DbSource):
    """SEBI PIT disclosures (insider_trades). Market buys and sells by promoters and
    insiders, pledges and their release; ESOP, gifts and inter-se transfers are routine."""

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    "SELECT * FROM insider_trades WHERE coalesce(filed_at, intimation_date::timestamp AT TIME ZONE 'Asia/Kolkata') >= :a "
                    "AND (CAST(:b AS timestamptz) IS NULL OR coalesce(filed_at, intimation_date::timestamp AT TIME ZONE 'Asia/Kolkata') <= :b)"
                ),
                {"a": since, "b": until},
            )
        ).mappings().all()
        out = []
        for r in rows:
            tx = (r["transaction_type"] or "").strip().lower()
            mode = (r["acq_mode"] or "").strip()
            cat = (r["person_category"] or "").strip()
            promoter = "promoter" in cat.lower()
            value = _f(r["security_value"])
            amount = round(value / 1e7, 2) if value else None
            if tx == "pledge" or mode.lower() == "pledge creation":
                typ, d = "pledge_create", -1
            elif tx == "pledge revoke" or "revok" in mode.lower():
                typ, d = "pledge_release", 1
            elif tx == "pledge invoke":
                typ, d = "pledge_create", -1
            elif mode in ("Market Purchase", "Market Sale") or (tx in ("buy", "sell") and mode in ("", "-", "Preferential Offer", "Off Market") and promoter):
                buy = tx == "buy" or mode == "Market Purchase"
                typ = ("promoter_" if promoter else "insider_") + ("buy" if buy else "sell")
                d = 1 if buy else -1
            else:
                typ, d = "routine", 0
            when = r["filed_at"] or _at(r["intimation_date"])
            side = "buy" if d > 0 else "sell" if d < 0 else None
            title = f"{r['acquirer_name']} ({cat or 'insider'}): {r['transaction_type'] or ''} via {mode or 'n/a'}" + (f", ₹{amount:,.2f} Cr" if amount else "")
            out.append(RawItem(
                source="nse_pit", native_id=str(r["nse_disclosure_id"]), published_at=when, seen_at=when if backfilled else datetime.now(IST),
                title=title[:400], kind="data", family="nse", trust=PRIMARY, url=r["xbrl_url"],
                hints={"entity": str(r["symbol_id"])},
                data={
                    "type": typ, "direction": d, "amount_cr": amount, "shares": _f(r["security_quantity"]), "party": r["acquirer_name"],
                    "category": cat, "mode": mode, "side": side, "stake_before_pct": _f(r["before_shares_pct"]),
                    "stake_after_pct": _f(r["after_shares_pct"]), "kind": "invocation" if tx == "pledge invoke" else None,
                },
                backfilled=backfilled,
            ))
        return out


class Deals(DbSource):
    """Bulk and block deals (smart_deals), published after the close. HFT rows skipped."""

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    "SELECT id, trade_date, kind, symbol, symbol_id, client_name, side, qty, price, value_cr FROM smart_deals "
                    "WHERE trade_date >= :a AND (CAST(:b AS date) IS NULL OR trade_date <= :b) AND NOT hft AND symbol_id IS NOT NULL"
                ),
                {"a": since.date(), "b": until.date() if until else None},
            )
        ).all()
        out = []
        for r in rows:
            buy = r.side.lower().startswith("b")
            when = _at(r.trade_date, 17, 30)
            out.append(RawItem(
                source="nse_deals", native_id=str(r.id), published_at=when, seen_at=when if backfilled else datetime.now(IST),
                title=f"{r.client_name} {'bought' if buy else 'sold'} {int(r.qty):,} shares at ₹{float(r.price):,.2f} ({r.kind} deal)",
                kind="data", family="nse", trust=PRIMARY, hints={"entity": str(r.symbol_id)},
                data={"type": "bulk_block", "direction": 1 if buy else -1, "amount_cr": round(float(r.value_cr), 2), "party": r.client_name,
                      "side": "buy" if buy else "sell", "deal_kind": r.kind, "shares": int(r.qty), "price": float(r.price)},
                backfilled=backfilled,
            ))
        return out


class BoardMeetings(DbSource):
    """Board meeting intimations (board_meetings): the results date is set."""

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    "SELECT id, symbol_id, meeting_date, purpose, announced_at, fetched_at, attachment_url FROM board_meetings "
                    "WHERE coalesce(announced_at, fetched_at) >= :a AND (CAST(:b AS timestamptz) IS NULL OR coalesce(announced_at, fetched_at) <= :b)"
                ),
                {"a": since, "b": until},
            )
        ).all()
        out = []
        for r in rows:
            when = r.announced_at or r.fetched_at
            typ = "results_date" if _RESULTS.search(r.purpose or "") else "board_meeting"
            out.append(RawItem(
                source="nse_board", native_id=f"{r.symbol_id}:{r.meeting_date}", published_at=when, seen_at=when if backfilled else datetime.now(IST),
                title=f"Board meeting on {r.meeting_date:%d %b %Y}: {r.purpose}"[:400], kind="data", family="nse", trust=PRIMARY,
                url=r.attachment_url, hints={"entity": str(r.symbol_id)},
                data={"type": typ, "meeting_date": r.meeting_date.isoformat(), "purpose": r.purpose}, backfilled=backfilled,
            ))
        return out


class StoredNews(DbSource):
    """Headlines already in the news table (same id as the live publisher source)."""

    async def fetch(self, session, since, until=None, *, backfilled=True):
        rows = (
            await session.execute(
                text("SELECT id, source, published_at, title, link FROM news WHERE published_at >= :a AND (CAST(:b AS timestamptz) IS NULL OR published_at <= :b)"),
                {"a": since, "b": until},
            )
        ).all()
        from app.application.services.news import SOURCE_LABEL

        return [
            RawItem(
                source="news_rss", native_id=r.id, published_at=r.published_at, seen_at=r.published_at, title=r.title, url=r.link,
                kind="news", family="news", trust=SECONDARY, category=SOURCE_LABEL.get(r.source, r.source),
                data={"publisher": SOURCE_LABEL.get(r.source, r.source), "feed": r.source}, backfilled=backfilled,
            )
            for r in rows
        ]


class FnoBan(DbSource):
    """The day a stock enters the F&O ban list."""

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    """
                    SELECT symbol_id, symbol, trade_date FROM (
                        SELECT symbol_id, symbol, trade_date, in_ban,
                               lag(in_ban) OVER (PARTITION BY symbol_id ORDER BY trade_date) AS was
                        FROM fno_daily WHERE trade_date >= CAST(:a AS date) - 10
                    ) t WHERE in_ban AND NOT coalesce(was, false) AND trade_date >= :a AND (CAST(:b AS date) IS NULL OR trade_date <= :b)
                    """
                ),
                {"a": since.date(), "b": until.date() if until else None},
            )
        ).all()
        return [
            RawItem(
                source="nse_fno_ban", native_id=f"{r.symbol}:{r.trade_date}", published_at=_at(r.trade_date, 8), seen_at=_at(r.trade_date, 8),
                title=f"{r.symbol} enters the F&O ban list", kind="data", family="nse", trust=PRIMARY, hints={"entity": str(r.symbol_id)},
                data={"type": "fno_ban", "direction": -1}, backfilled=backfilled,
            )
            for r in rows
        ]


class PledgeChanges(DbSource):
    """Quarter-on-quarter change in promoter pledge from the shareholding pattern
    (one point or more)."""

    async def fetch(self, session, since, until=None, *, backfilled=False):
        rows = (
            await session.execute(
                text(
                    """
                    SELECT * FROM (
                        SELECT symbol_id, period_end, broadcast_at, promoter_pledge_pct AS now,
                               lag(promoter_pledge_pct) OVER (PARTITION BY symbol_id ORDER BY period_end) AS before
                        FROM shareholding_period
                    ) t WHERE broadcast_at >= :a AND (CAST(:b AS timestamptz) IS NULL OR broadcast_at <= :b)
                      AND now IS NOT NULL AND before IS NOT NULL AND abs(now - before) >= 1
                    """
                ),
                {"a": since, "b": until},
            )
        ).all()
        out = []
        for r in rows:
            up = r.now > r.before
            out.append(RawItem(
                source="nse_shp", native_id=f"{r.symbol_id}:{r.period_end}", published_at=r.broadcast_at, seen_at=r.broadcast_at,
                title=f"Promoter pledge {'up' if up else 'down'} from {float(r.before):.1f}% to {float(r.now):.1f}% of promoter holding (quarter to {r.period_end:%b %Y})",
                kind="data", family="nse", trust=PRIMARY, hints={"entity": str(r.symbol_id)},
                data={"type": "pledge_create" if up else "pledge_release", "direction": -1 if up else 1, "pledge_before_pct": float(r.before), "pledge_after_pct": float(r.now), "period_end": r.period_end.isoformat()},
                backfilled=backfilled,
            ))
        return out


def db_sources() -> list[DbSource]:
    return [
        DocumentFilings("db_docs", "nse", PRIMARY, 600, 300, timedelta(days=3)),
        InsiderTrades("db_insider", "nse", PRIMARY, 600, 300, timedelta(days=3)),
        Deals("db_deals", "nse", PRIMARY, 1800, 1800, timedelta(days=4)),
        BoardMeetings("db_board", "nse", PRIMARY, 1800, 900, timedelta(days=3)),
        FnoBan("db_fno_ban", "nse", PRIMARY, 3600, 3600, timedelta(days=3)),
        PledgeChanges("db_pledge", "nse", PRIMARY, 3600, 3600, timedelta(days=7)),
    ]


def history_sources() -> list[DbSource]:
    """Everything that can be replayed from 2020 for base rates."""
    return [
        CatalystHistory("hist_catalysts", "nse", PRIMARY, 0, 0, timedelta(0)),
        DocumentFilings("hist_docs", "nse", PRIMARY, 0, 0, timedelta(0)),
        InsiderTrades("hist_insider", "nse", PRIMARY, 0, 0, timedelta(0)),
        Deals("hist_deals", "nse", PRIMARY, 0, 0, timedelta(0)),
        BoardMeetings("hist_board", "nse", PRIMARY, 0, 0, timedelta(0)),
        FnoBan("hist_fno_ban", "nse", PRIMARY, 0, 0, timedelta(0)),
        PledgeChanges("hist_pledge", "nse", PRIMARY, 0, 0, timedelta(0)),
        StoredNews("hist_news", "news", SECONDARY, 0, 0, timedelta(0)),
    ]


def describe(items: list[RawItem]) -> dict[str, Any]:
    by: dict[str, int] = {}
    for i in items:
        by[i.source] = by.get(i.source, 0) + 1
    return by
