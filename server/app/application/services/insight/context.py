"""Everything the insight layers read for one stock, loaded once per request.

Each loader runs one query the first time a layer asks for it, so a request for
two layers does not pay for the other seven. Pure helpers (quarter dedupe,
results dates) live here too so tests can call them without a database.
"""

from __future__ import annotations

import bisect
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

IST = timezone(timedelta(hours=5, minutes=30))
CLOSE_IST = (15, 30)
SOURCE_RANK = {"nse": 0, "bse": 1, "yahoo": 2}
RESULT_DESCS = ("Financial Result Updates", "Outcome of Board Meeting", "Integrated Filing- Financial")
HISTORY_START = date(2019, 1, 1)


# News engine type -> the older catalyst tag the story/moves layers group by.
NEWS_TAG = {
    "order_win": "order", "order_cancel": "legal", "capacity": "capex", "capex": "capex",
    "acquisition": "acquisition", "merger": "acquisition", "divestment": "acquisition", "open_offer": "acquisition", "partnership": "acquisition",
    "fund_raise": "fund_raise", "rating_up": "rating", "rating_down": "rating", "rating_action": "rating", "default": "rating",
    "approval": "approval", "launch": "approval", "fda_observation": "legal", "licence_loss": "legal",
    "dividend": "payout", "buyback": "payout", "bonus_split": "payout",
    "stake_change": "stake", "promoter_buy": "stake", "promoter_sell": "stake", "pledge_create": "stake", "pledge_release": "stake",
    "top_mgmt_change": "management", "auditor_resign": "auditor",
    "penalty": "legal", "court_order": "legal", "sebi_order": "legal", "litigation": "legal", "insolvency": "legal", "forensic_audit": "legal",
}


@dataclass(slots=True)
class PriceDay:
    d: date
    open: float
    close: float  # split/bonus adjusted
    change_pct: float | None


@dataclass(slots=True)
class Quarter:
    period_end: date
    sales: float | None
    pat: float | None
    eps: float | None
    announced: date | None = None  # first trading-relevant date the numbers were public
    announced_at: datetime | None = None
    estimated: bool = False  # announced = legal deadline, not a filing we saw
    sales_yoy: float | None = None
    pat_yoy: float | None = None
    accelerating: bool | None = None
    grade: str = "unknown"  # strong | good | mixed | weak | unknown
    # Every source's (sales, pat) for this quarter: YoY compares like with like.
    sources: dict[str, tuple[float | None, float | None]] = field(default_factory=dict)

    @property
    def label(self) -> str:
        m, y = self.period_end.month, self.period_end.year
        q = {6: 1, 9: 2, 12: 3, 3: 4}.get(m)
        fy = y + 1 if m > 3 else y
        return f"Q{q} FY{fy % 100:02d}" if q else self.period_end.isoformat()


def pick_quarters(rows: list[tuple[date, str, float | None, float | None, float | None]]) -> list[Quarter]:
    """One row per quarter: prefer NSE, then BSE, then Yahoo; fill blanks from the others."""
    by_period: dict[date, list[tuple[int, float | None, float | None, float | None]]] = {}
    for period_end, source, sales, pat, eps in rows:
        by_period.setdefault(period_end, []).append((SOURCE_RANK.get(source, 9), sales, pat, eps))
    out: list[Quarter] = []
    for period_end in sorted(by_period):
        cands = sorted(by_period[period_end], key=lambda r: r[0])

        def first(i: int) -> float | None:
            return next((c[i] for c in cands if c[i] is not None), None)

        q = Quarter(period_end, first(1), first(2), first(3))
        out.append(q)
    srcs: dict[date, dict[str, tuple[float | None, float | None]]] = {}
    for period_end, source, sales, pat, _ in rows:
        srcs.setdefault(period_end, {})[source] = (sales, pat)
    for q in out:
        q.sources = srcs.get(q.period_end, {})
    return out


def grade_quarters(qs: list[Quarter]) -> None:
    """YoY growth against the same quarter a year earlier, and whether profit growth sped up."""
    by_end = {q.period_end: q for q in qs}
    prev_yoy: float | None = None
    for q in qs:
        year_ago = by_end.get(_year_before(q.period_end))
        if year_ago:
            # Prefer a source that reported both quarters (same accounts basis).
            common = sorted(set(q.sources) & set(year_ago.sources), key=lambda s: SOURCE_RANK.get(s, 9))
            now, then = (q.sources[common[0]], year_ago.sources[common[0]]) if common else ((q.sales, q.pat), (year_ago.sales, year_ago.pat))
            q.sales_yoy = _growth(now[0], then[0])
            q.pat_yoy = _growth(now[1], then[1])
        if q.pat_yoy is not None and prev_yoy is not None:
            q.accelerating = q.pat_yoy > prev_yoy
        prev_yoy = q.pat_yoy
        q.grade = _grade(q)


def _grade(q: Quarter) -> str:
    if q.pat is not None and q.pat < 0:
        return "weak"
    s, p = q.sales_yoy, q.pat_yoy
    if s is None and p is None:
        return "unknown"
    if (p or 0) >= 20 and (s or 0) >= 10 and q.accelerating:
        return "strong"
    if (p is None or p > 0) and (s is None or s >= 0):
        return "good"
    if (p is not None and p < 0) and (s is not None and s < 0):
        return "weak"
    return "mixed"


def _growth(now: float | None, before: float | None) -> float | None:
    if now is None or before is None or before <= 0:
        return None
    return (now / before - 1) * 100


def _year_before(d: date) -> date:
    try:
        return d.replace(year=d.year - 1)
    except ValueError:  # 29 Feb
        return d.replace(year=d.year - 1, day=28)


def legal_deadline(period_end: date) -> date:
    """SEBI LODR: 45 days after a quarter, 60 after the year-end quarter."""
    return period_end + timedelta(days=60 if period_end.month == 3 else 45)


def assign_announcements(
    qs: list[Quarter],
    filings: list[datetime],
    fallback: dict[date, datetime] | None = None,
) -> None:
    """Date each quarter by its results filing (first one after the quarter ended,
    within 100 days). Without a filing, fall back to the legal deadline: by then the
    numbers were public, so the chart never shows them earlier than reality."""
    stamps = sorted(filings)
    days = [s.astimezone(IST).date() for s in stamps]
    for q in qs:
        i = bisect.bisect_right(days, q.period_end)
        if i < len(days) and days[i] <= q.period_end + timedelta(days=100):
            q.announced, q.announced_at = days[i], stamps[i]
        elif fallback and q.period_end in fallback:
            q.announced_at = fallback[q.period_end]
            q.announced = q.announced_at.astimezone(IST).date()
        else:
            q.announced, q.estimated = legal_deadline(q.period_end), True


def reaction_index(days: list[date], announced: date, announced_at: datetime | None) -> int | None:
    """Index of the first session that could react: same day if filed before the
    close, otherwise the next session."""
    after_close = False
    if announced_at is not None:
        local = announced_at.astimezone(IST)
        after_close = (local.hour, local.minute) >= CLOSE_IST
    i = bisect.bisect_left(days, announced)
    if i < len(days) and days[i] == announced and after_close:
        i += 1
    return i if 0 < i < len(days) else None


def known_at(items: list[Any], when: date, key) -> Any | None:
    """Last item whose public date (key) is on or before `when`."""
    best = None
    for it in items:
        k = key(it)
        if k is not None and k <= when:
            best = it
    return best


# ---- cache ---------------------------------------------------------------

_MARKET_CACHE: dict[str, tuple[float, dict[date, float]]] = {}
_MARKET_TTL_S = 1800


@dataclass
class InsightContext:
    session: AsyncSession
    symbol: str
    symbol_id: UUID
    name: str
    industry: str | None
    sector: str | None
    shares: int | None
    _memo: dict[str, Any] = field(default_factory=dict)

    @classmethod
    async def load(cls, session: AsyncSession, symbol: str) -> "InsightContext | None":
        row = (
            await session.execute(
                text(
                    """
                    SELECT s.id, s.name, m.industry, m.sector,
                           COALESCE(m.shares_outstanding, m.issued_shares) AS shares
                    FROM symbols s LEFT JOIN symbol_meta m ON m.symbol_id = s.id
                    WHERE s.symbol = :sym
                    """
                ),
                {"sym": symbol.upper()},
            )
        ).first()
        if not row:
            return None
        return cls(session, symbol.upper(), row.id, row.name, row.industry, row.sector, row.shares)

    async def _once(self, key: str, fn):
        if key not in self._memo:
            self._memo[key] = await fn()
        return self._memo[key]

    async def _rows(self, sql: str, **params):
        return (await self.session.execute(text(sql), {"sid": self.symbol_id, **params})).all()

    # ---- prices --------------------------------------------------------

    async def prices(self) -> list[PriceDay]:
        async def load():
            rows = await self._rows(
                """
                SELECT trading_date, open * adj_factor AS o, close * adj_factor AS c, change_pct
                FROM daily_prices WHERE symbol_id = :sid AND trading_date >= :start
                ORDER BY trading_date
                """,
                start=HISTORY_START,
            )
            return [PriceDay(r.trading_date, float(r.o), float(r.c), None if r.change_pct is None else float(r.change_pct)) for r in rows]

        return await self._once("prices", load)

    async def ohlcv(self):
        """Split-adjusted daily OHLCV as pattern Days."""
        from app.application.services.insight.patterns import Day

        async def load():
            rows = await self._rows(
                """
                SELECT trading_date, open * adj_factor AS o, high * adj_factor AS h, low * adj_factor AS l,
                       close * adj_factor AS c, volume / NULLIF(adj_factor, 0) AS v
                FROM daily_prices WHERE symbol_id = :sid AND trading_date >= :start
                ORDER BY trading_date
                """,
                start=HISTORY_START,
            )
            return [Day(r.trading_date, float(r.o), float(r.h), float(r.l), float(r.c), float(r.v or 0)) for r in rows]

        return await self._once("ohlcv", load)

    async def fno(self) -> list[dict[str, Any]]:
        async def load():
            rows = await self._rows(
                """
                SELECT trade_date, futures_oi, futures_oi_chg, call_oi, put_oi, max_pain_strike, rollover_pct, in_ban
                FROM fno_daily WHERE symbol_id = :sid ORDER BY trade_date
                """
            )
            return [dict(r._mapping) for r in rows]

        return await self._once("fno", load)

    async def returns(self) -> dict[date, float]:
        """Daily % change, from adjusted closes (corporate-action days stay clean)."""

        async def load():
            px = await self.prices()
            return {b.d: (b.close / a.close - 1) * 100 for a, b in zip(px, px[1:]) if a.close > 0}

        return await self._once("returns", load)

    # ---- fundamentals --------------------------------------------------

    async def quarters(self) -> list[Quarter]:
        async def load():
            rows = await self._rows(
                """
                SELECT period_end, source, sales_cr, pat_cr, eps_diluted
                FROM fundamentals_period WHERE symbol_id = :sid AND period_type = 'Q'
                ORDER BY period_end
                """
            )
            qs = pick_quarters(
                [(r.period_end, r.source, _f(r.sales_cr), _f(r.pat_cr), _f(r.eps_diluted)) for r in rows]
            )
            grade_quarters(qs)
            filings = await self._rows(
                """
                SELECT COALESCE(event_at, event_date::timestamp AT TIME ZONE 'Asia/Kolkata') AS at
                FROM catalysts
                WHERE symbol_id = :sid AND tag = 'results' AND nse_desc = ANY(:descs)
                  AND (title ILIKE '%result%' OR nse_desc = 'Integrated Filing- Financial')
                """,
                descs=list(RESULT_DESCS),
            )
            xbrl = await self._rows(
                "SELECT period_end, min(broadcast_at) AS at FROM nse_filings WHERE symbol = :sym AND broadcast_at IS NOT NULL GROUP BY 1",
                sym=self.symbol,
            )
            assign_announcements(qs, [r.at for r in filings], {r.period_end: r.at for r in xbrl if r.period_end})
            return qs

        return await self._once("quarters", load)

    async def annuals(self) -> list[dict[str, Any]]:
        async def load():
            rows = await self._rows(
                """
                SELECT DISTINCT ON (period_end) period_end, pat_cr, cfo_cr, sales_cr
                FROM fundamentals_period WHERE symbol_id = :sid AND period_type = 'Y'
                ORDER BY period_end, (cfo_cr IS NULL), source
                """
            )
            return [{"period_end": r.period_end, "pat": _f(r.pat_cr), "cfo": _f(r.cfo_cr), "sales": _f(r.sales_cr)} for r in rows]

        return await self._once("annuals", load)

    async def shareholding(self) -> list[dict[str, Any]]:
        async def load():
            rows = await self._rows(
                """
                SELECT period_end, broadcast_at, promoter_pct, promoter_pledge_pct, fii_pct, dii_pct
                FROM shareholding_period WHERE symbol_id = :sid
                  AND (promoter_pct IS NOT NULL OR fii_pct IS NOT NULL)
                ORDER BY period_end
                """
            )
            out = []
            for r in rows:
                public = r.broadcast_at.astimezone(IST).date() if r.broadcast_at else legal_deadline(r.period_end) - timedelta(days=24)
                out.append(
                    {
                        "period_end": r.period_end,
                        "public": public,
                        "promoter": _f(r.promoter_pct),
                        "pledge": _f(r.promoter_pledge_pct),
                        "fii": _f(r.fii_pct),
                        "dii": _f(r.dii_pct),
                    }
                )
            return out

        return await self._once("shareholding", load)

    # ---- events --------------------------------------------------------

    async def stock_events(self) -> list[tuple[date, str, float | None]]:
        async def load():
            rows = await self._rows(
                "SELECT event_date, kind, value FROM stock_events WHERE symbol_id = :sid ORDER BY event_date"
            )
            return [(r.event_date, r.kind, _f(r.value)) for r in rows]

        return await self._once("stock_events", load)

    async def catalysts(self) -> list[dict[str, Any]]:
        """Filings and news per day and kind, from the news engine (one story counted
        once, penalties never read as orders). Falls back to the old catalysts table
        when the news engine has nothing for this stock."""

        async def load():
            rows = await self._rows(
                """
                SELECT (published_at AT TIME ZONE 'Asia/Kolkata')::date AS d, type, max(priority) AS pri,
                       (array_agg(title ORDER BY priority DESC))[1] AS title,
                       sum((facts->>'amount_cr')::numeric) FILTER (WHERE facts ? 'amount_cr') AS value_cr, count(*) AS n
                FROM ne_event WHERE symbol_id = :sid AND novelty AND type NOT IN ('results', 'routine', 'news', 'analyst_meet', 'kmp_change', 'director_change', 'board_meeting')
                GROUP BY 1, 2 ORDER BY 1
                """
            )
            if rows:
                return [
                    {"d": r.d, "tag": NEWS_TAG.get(r.type, "press"), "type": r.type, "title": r.title or r.type, "value_cr": _f(r.value_cr), "n": r.n, "priority": r.pri}
                    for r in rows
                ]
            rows = await self._rows(
                """
                SELECT event_date, tag, min(title) AS title, sum(value_cr) AS value_cr, count(*) AS n
                FROM catalysts WHERE symbol_id = :sid AND tag <> 'results'
                GROUP BY 1, 2 ORDER BY 1
                """
            )
            return [{"d": r.event_date, "tag": r.tag, "title": r.title or r.tag, "value_cr": _f(r.value_cr), "n": r.n} for r in rows]

        return await self._once("catalysts", load)

    async def insider(self) -> list[dict[str, Any]]:
        async def load():
            rows = await self._rows(
                """
                SELECT intimation_date AS d, transaction_type AS side,
                       sum(security_value) / 1e7 AS value_cr, count(DISTINCT acquirer_name) AS people,
                       bool_or(person_category ILIKE 'promoter%') AS promoter
                FROM insider_trades
                WHERE symbol_id = :sid AND acq_mode IN ('Market Purchase', 'Market Sale')
                GROUP BY 1, 2 ORDER BY 1
                """
            )
            return [{"d": r.d, "buy": r.side == "Buy", "value_cr": _f(r.value_cr), "people": r.people, "promoter": bool(r.promoter)} for r in rows]

        return await self._once("insider", load)

    async def deals(self) -> list[dict[str, Any]]:
        async def load():
            rows = await self._rows(
                """
                SELECT trade_date AS d, lower(side) AS side, sum(value_cr) AS value_cr,
                       left(string_agg(DISTINCT client_name, ', '), 120) AS who
                FROM smart_deals WHERE symbol_id = :sid AND NOT hft
                GROUP BY 1, 2 ORDER BY 1
                """
            )
            return [{"d": r.d, "buy": r.side == "buy", "value_cr": _f(r.value_cr), "who": r.who} for r in rows]

        return await self._once("deals", load)

    async def signals(self) -> dict[date, int]:
        async def load():
            rows = await self._rows("SELECT d, flags FROM signal_history WHERE symbol_id = :sid ORDER BY d")
            return {r.d: int(r.flags) for r in rows}

        return await self._once("signals", load)

    # ---- market and industry ------------------------------------------

    async def market_returns(self) -> dict[date, float]:
        """Nifty 50 daily % where we have it; before that, the equal-weight average of all stocks."""
        hit = _MARKET_CACHE.get("market")
        if hit and time.monotonic() - hit[0] < _MARKET_TTL_S:
            return hit[1]
        rows = (
            await self.session.execute(
                text(
                    """
                    WITH ew AS (
                        SELECT trading_date AS d, avg(LEAST(GREATEST(change_pct, -20), 20)) AS r
                        FROM daily_prices WHERE trading_date >= :start AND change_pct IS NOT NULL
                        GROUP BY 1 HAVING count(*) > 200
                    ), nifty AS (
                        SELECT trading_date AS d, change_pct AS r FROM index_prices
                        WHERE code = 'NIFTY50' AND change_pct IS NOT NULL
                    )
                    SELECT ew.d, COALESCE(nifty.r, ew.r) AS r FROM ew LEFT JOIN nifty USING (d)
                    """
                ),
                {"start": HISTORY_START},
            )
        ).all()
        out = {r.d: float(r.r) for r in rows}
        _MARKET_CACHE["market"] = (time.monotonic(), out)
        return out

    async def industry_members(self) -> list[tuple[UUID, str]]:
        async def load():
            if not self.industry:
                return []
            rows = (
                await self.session.execute(
                    text(
                        """
                        SELECT s.id, s.symbol FROM symbols s JOIN symbol_meta m ON m.symbol_id = s.id
                        WHERE m.industry = :ind AND s.is_active
                        """
                    ),
                    {"ind": self.industry},
                )
            ).all()
            return [(r.id, r.symbol) for r in rows]

        return await self._once("members", load)

    async def member_returns(self, start: date) -> dict[str, dict[date, float]]:
        """Daily % (adjusted) for every industry member since `start`, by symbol."""

        async def load():
            members = await self.industry_members()
            if not members:
                return {}
            rows = (
                await self.session.execute(
                    text(
                        """
                        SELECT symbol_id, trading_date AS d, close * adj_factor AS c
                        FROM daily_prices WHERE symbol_id = ANY(:ids) AND trading_date >= :start
                        ORDER BY symbol_id, trading_date
                        """
                    ),
                    {"ids": [m[0] for m in members], "start": start},
                )
            ).all()
            names = dict(members)
            out: dict[str, dict[date, float]] = {}
            prev: dict[UUID, float] = {}
            for r in rows:
                c = float(r.c)
                p = prev.get(r.symbol_id)
                if p and p > 0:
                    ret = (c / p - 1) * 100
                    if abs(ret) <= 25:  # a missed corporate action, not a move
                        out.setdefault(names[r.symbol_id], {})[r.d] = ret
                prev[r.symbol_id] = c
            return out

        return await self._once(f"member_returns:{start}", load)


def _f(v) -> float | None:
    return None if v is None else float(v)
