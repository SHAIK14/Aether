"""Reads the tested setup through the scanner, ranks it (shortlist.py) and adds
each name's context: its last material catalyst in 90 days, with size, and the
next results date."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.burst_monitor_service import _note
from app.application.services.scanner_service import ScanClause, ScanGroup, ScannerService
from app.application.services.shortlist import rank

# "Leaders Near Highs" from the Tested Setups presets.
SETUP = [
    ScanClause(id="band", value="rs|80|99"),
    ScanClause(id="band", value="from_high|0|10"),
    ScanClause(id="above_sma50", value=True),
    ScanClause(id="tv20_min", value=5),
]
KEEP = (
    "symbol", "name", "industry", "close", "change_pct", "rs_rating", "pct_from_52w", "adr",
    "fuel_state", "ext_atr", "group_hot_pct", "order_book_years", "shariah_tasis", "shariah_aaoifi",
    "score", "why",
)

_CONTEXT = text(
    """
    SELECT s.symbol, c.tag, c.title, c.url, c.event_date, c.value_cr,
           ys.sales_cr AS yearly_sales, q.sales_cr AS q_sales, q.pat_cr AS q_pat,
           ql.sales_cr AS ql_sales, ql.pat_cr AS ql_pat, bm.meeting_date AS next_results
    FROM symbols s
    LEFT JOIN LATERAL (
        -- The last thing that actually changed the story, not routine filings.
        SELECT tag, title, url, event_date, value_cr FROM catalysts c
        WHERE c.symbol_id = s.id AND c.event_date >= CAST(:today AS date) - 90
          AND c.tag IN ('results', 'order', 'capex', 'acquisition', 'approval', 'fund_raise')
        ORDER BY c.event_date DESC, c.value_cr DESC NULLS LAST LIMIT 1
    ) c ON TRUE
    LEFT JOIN LATERAL (
        SELECT sales_cr FROM fundamentals_period f
        WHERE f.symbol_id = s.id AND f.period_type = 'Y' AND f.sales_cr > 0
        ORDER BY f.period_end DESC LIMIT 1
    ) ys ON c.tag = 'order'
    LEFT JOIN LATERAL (
        SELECT period_end, sales_cr, pat_cr FROM fundamentals_period f
        WHERE f.symbol_id = s.id AND f.period_type = 'Q' AND f.sales_cr IS NOT NULL
          AND f.period_end < c.event_date AND f.period_end >= c.event_date - 100
        ORDER BY f.period_end DESC, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END LIMIT 1
    ) q ON c.tag = 'results'
    LEFT JOIN LATERAL (
        SELECT sales_cr, pat_cr FROM fundamentals_period f
        WHERE f.symbol_id = s.id AND f.period_type = 'Q' AND f.sales_cr IS NOT NULL
          AND f.period_end BETWEEN q.period_end - 375 AND q.period_end - 355
        ORDER BY f.period_end DESC, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END LIMIT 1
    ) ql ON q.period_end IS NOT NULL
    LEFT JOIN LATERAL (
        SELECT meeting_date FROM board_meetings b
        WHERE b.symbol_id = s.id AND b.meeting_date BETWEEN CAST(:today AS date) AND CAST(:today AS date) + 45
        ORDER BY b.meeting_date LIMIT 1
    ) bm ON TRUE
    WHERE s.symbol = ANY(:symbols)
    """
)


# The ranked list changes only with the nightly data; keep it per trading date.
_CACHE: dict[str, object] = {}


class ShortlistService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self) -> dict:
        """The ranked list (cached for the trading date) plus each stock's latest news
        engine story (fresh on every call)."""
        asof = (await self._session.execute(text("SELECT max(trading_date) FROM daily_prices"))).scalar()
        base = _CACHE.get("data") if _CACHE.get("asof") == asof else None
        if base is None:
            base = await self._build()
            _CACHE.update(asof=asof, data=base)
        out = {**base}
        try:
            from app.news_plugs.queries import stories_for_symbols

            syms = [r["symbol"] for k in ("ready", "moving", "late") for r in base[k]]
            stories = await stories_for_symbols(self._session, syms, days=30)
            # Tested (Studies, 2026-12-06): leaders near highs with a negative story of
            # priority 55+ in the last 10 days did -0.6 pts vs all stocks over 60 days,
            # against +1.3 pts for the setup as a whole (718 vs 23,169 signals since 2021).
            # Good news gave no steady edge, so it does not move the rank.
            bad = await stories_for_symbols(self._session, syms, days=10, min_priority=55)
            bad = {k: v for k, v in bad.items() if v["direction"] < 0}
            for k in ("ready", "moving", "late"):
                rows = [{**r, "story": stories.get(r["symbol"]), "bad_news": bad.get(r["symbol"])} for r in base[k]]
                out[k] = sorted(rows, key=lambda r: r["bad_news"] is not None)  # stable: keeps the tested order otherwise
        except Exception:  # noqa: BLE001 -- the list still works without the news engine
            await self._session.rollback()
        return out

    async def _build(self) -> dict:
        result = await ScannerService(self._session).run([ScanGroup(mode="all", clauses=SETUP)], limit=500)
        buckets = rank([asdict(h) for h in result.rows])
        symbols = [h["symbol"] for rows in buckets.values() for h in rows]
        context = {}
        if symbols:
            rows = (await self._session.execute(_CONTEXT, {"symbols": symbols, "today": date.today()})).all()
            context = {r.symbol: r for r in rows}

        def row(h: dict) -> dict:
            c = context.get(h["symbol"])
            out = {k: h.get(k) for k in KEEP}
            out.update(
                catalyst_tag=c.tag if c else None,
                catalyst_date=c.event_date if c else None,
                catalyst_title=c.title if c else None,
                catalyst_url=c.url if c else None,
                catalyst_note=_note(c) if c and c.tag else None,
                next_results=c.next_results if c else None,
            )
            return out

        return {
            "asof": result.asof,
            "matched": result.hit_count,
            "ready": [row(h) for h in buckets["ready"]],
            "moving": [row(h) for h in buckets["moving"]],
            "late": [row(h) for h in buckets["late"]],
            "how": (
                "Leaders near highs: RS 80+, within 10% of the 52-week high, above the 50-day average, "
                "Rs 5 Cr+ traded a day. Ranked by signals that held in the track record: hot group (+2), "
                "RS 90+ (+1), ADR 4%+ (+1). At most 3 per industry. Sorted by state; it does not predict the day."
            ),
        }
