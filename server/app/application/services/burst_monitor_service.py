"""Burst monitor: how many liquid stocks moved +/-4% each day, and which
industries those moves are clustering in.

Reads stock_events (burst_up / burst_dn, see fuel.py for the definition).
A single big day is noise; the same industry showing more distinct movers
across 5 and 10 sessions is the early-rotation read.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import text

from app.application.services.news import SOURCE_LABEL
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.catalyst_quality import order_note, results_growth, results_note

# Ignore industries too small for a cluster to mean anything.
MIN_INDUSTRY_MEMBERS = 6

_DAYS = text(
    """
    WITH d AS (
        SELECT DISTINCT trading_date FROM daily_prices ORDER BY trading_date DESC LIMIT :sessions
    )
    SELECT d.trading_date,
           count(*) FILTER (WHERE e.kind = 'burst_up') AS up,
           count(*) FILTER (WHERE e.kind = 'burst_dn') AS down
    FROM d
    LEFT JOIN stock_events e
      ON e.event_date = d.trading_date AND e.kind IN ('burst_up', 'burst_dn')
    GROUP BY 1 ORDER BY 1
    """
)

_INDUSTRIES = text(
    """
    WITH d AS (
        SELECT trading_date, row_number() OVER (ORDER BY trading_date DESC) AS rn
        FROM (SELECT DISTINCT trading_date FROM daily_prices
              ORDER BY trading_date DESC LIMIT 20) t
    ), members AS (
        SELECT m.industry, max(m.sector) AS sector, count(*) AS n
        FROM symbol_meta m JOIN symbols s ON s.id = m.symbol_id
        WHERE s.is_active AND m.industry IS NOT NULL AND m.industry <> ''
          AND m.market_cap_cr >= :min_mcap
        GROUP BY 1
    ), ev AS (
        SELECT m.industry, e.symbol_id, s.symbol, d.rn, e.value
        FROM stock_events e
        JOIN d ON d.trading_date = e.event_date
        JOIN symbols s ON s.id = e.symbol_id AND s.is_active
        JOIN symbol_meta m ON m.symbol_id = e.symbol_id
        WHERE e.kind = 'burst_up' AND m.market_cap_cr >= :min_mcap
    ), agg AS (
        SELECT industry,
               count(DISTINCT symbol_id) FILTER (WHERE rn = 1) AS d1,
               count(DISTINCT symbol_id) FILTER (WHERE rn <= 5) AS d5,
               count(DISTINCT symbol_id) FILTER (WHERE rn <= 10) AS d10,
               count(DISTINCT symbol_id) AS d20
        FROM ev GROUP BY 1
    ), names AS (
        SELECT industry, array_agg(symbol ORDER BY bursts DESC, best DESC) AS symbols
        FROM (
            SELECT industry, symbol, count(*) AS bursts, max(value) AS best
            FROM ev WHERE rn <= 10 GROUP BY 1, 2
        ) t GROUP BY 1
    )
    SELECT a.industry, mb.sector, mb.n AS members, a.d1, a.d5, a.d10, a.d20,
           COALESCE(n.symbols[1:6], '{}') AS symbols
    FROM agg a
    JOIN members mb ON mb.industry = a.industry
    LEFT JOIN names n ON n.industry = a.industry
    WHERE mb.n >= :min_members AND a.d10 >= 2
    ORDER BY a.d10::float / mb.n DESC, a.d10 DESC
    LIMIT :limit
    """
)


# Today's up-bursts with the most recent tagged announcement from the last
# 5 calendar days, if any -- "what moved and why".
_MOVERS = text(
    """
    SELECT s.symbol, m.industry, e.value AS pct, c.tag, c.title, c.url, c.event_date,
           c.value_cr, ys.sales_cr AS yearly_sales, q.sales_cr AS q_sales, q.pat_cr AS q_pat,
           ql.sales_cr AS ql_sales, ql.pat_cr AS ql_pat,
           n.title AS news_title, n.link AS news_link, n.source AS news_source,
           pc.tag AS prior_tag, pc.title AS prior_title, pc.url AS prior_url,
           pc.event_date AS prior_date, pc.value_cr AS prior_value,
           sn.title AS sector_title, sn.link AS sector_link, sn.source AS sector_source, m.sector,
           g.movers AS group_movers, g.members AS group_members
    FROM stock_events e
    JOIN symbols s ON s.id = e.symbol_id AND s.is_active
    JOIN symbol_meta m ON m.symbol_id = e.symbol_id
    LEFT JOIN LATERAL (
        SELECT tag, title, url, event_date, value_cr FROM catalysts c
        WHERE c.symbol_id = e.symbol_id
          AND c.event_date BETWEEN e.event_date - 5 AND e.event_date
          AND c.tag NOT IN ('management', 'stake', 'payout')
        ORDER BY (c.tag = 'press'), c.event_date DESC, c.value_cr DESC NULLS LAST, c.event_at DESC
        LIMIT 1
    ) c ON TRUE
    -- Catalyst size: yearly sales for an order, the reported quarter and the
    -- same quarter a year earlier for results.
    LEFT JOIN LATERAL (
        SELECT sales_cr FROM fundamentals_period f
        WHERE f.symbol_id = e.symbol_id AND f.period_type = 'Y' AND f.sales_cr > 0
        ORDER BY f.period_end DESC LIMIT 1
    ) ys ON c.tag = 'order'
    LEFT JOIN LATERAL (
        SELECT period_end, sales_cr, pat_cr FROM fundamentals_period f
        WHERE f.symbol_id = e.symbol_id AND f.period_type = 'Q'
          AND f.period_end < c.event_date AND f.period_end >= c.event_date - 100
          AND f.sales_cr IS NOT NULL
        ORDER BY f.period_end DESC, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END LIMIT 1
    ) q ON c.tag = 'results'
    LEFT JOIN LATERAL (
        SELECT sales_cr, pat_cr FROM fundamentals_period f
        WHERE f.symbol_id = e.symbol_id AND f.period_type = 'Q'
          AND f.period_end BETWEEN q.period_end - 375 AND q.period_end - 355
          AND f.sales_cr IS NOT NULL
        ORDER BY f.period_end DESC, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END LIMIT 1
    ) ql ON q.period_end IS NOT NULL
    LEFT JOIN LATERAL (
        SELECT n.title, n.link, n.source FROM news n
        JOIN news_symbols x ON x.news_id = n.id
        WHERE x.symbol_id = e.symbol_id
          AND n.published_at >= e.event_date - 3 AND n.published_at < e.event_date + 2
        ORDER BY n.published_at DESC LIMIT 1
    ) n ON TRUE
    LEFT JOIN LATERAL (
        -- Story memory: the last material catalyst in the 90 days before the
        -- recent window. A move often continues an older story.
        SELECT tag, title, url, event_date, value_cr FROM catalysts p
        WHERE p.symbol_id = e.symbol_id
          AND p.event_date BETWEEN e.event_date - 90 AND e.event_date - 6
          AND p.tag IN ('results', 'order', 'capex', 'acquisition', 'approval', 'fund_raise')
        ORDER BY p.event_date DESC, p.value_cr DESC NULLS LAST LIMIT 1
    ) pc ON c.tag IS NULL
    LEFT JOIN LATERAL (
        -- A headline about the stock's sector that names no company.
        SELECT n.title, n.link, n.source FROM news n
        JOIN news_sectors x ON x.news_id = n.id
        WHERE x.sector = m.sector
          AND n.published_at >= e.event_date - 2 AND n.published_at < e.event_date + 2
        ORDER BY n.published_at DESC LIMIT 1
    ) sn ON TRUE
    LEFT JOIN LATERAL (
        -- How many of the stock's industry also burst today.
        SELECT count(*) FILTER (WHERE e2.symbol_id IS NOT NULL) AS movers, count(*) AS members
        FROM symbol_meta m2
        JOIN symbols s2 ON s2.id = m2.symbol_id AND s2.is_active
        LEFT JOIN stock_events e2
          ON e2.symbol_id = m2.symbol_id AND e2.kind = 'burst_up' AND e2.event_date = e.event_date
        WHERE m2.industry = m.industry AND m2.market_cap_cr >= :min_mcap
    ) g ON TRUE
    WHERE e.kind = 'burst_up' AND e.event_date = :asof AND m.market_cap_cr >= :min_mcap
    ORDER BY (c.tag IS NULL AND n.title IS NULL), e.value DESC
    LIMIT :limit
    """
)


class BurstMonitorService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, *, sessions: int = 30, min_mcap_cr: float = 500, limit: int = 15) -> dict:
        day_rows = (await self._session.execute(_DAYS, {"sessions": sessions})).all()
        days = [{"date": r.trading_date, "up": int(r.up), "down": int(r.down)} for r in day_rows]
        ind_rows = (
            await self._session.execute(
                _INDUSTRIES,
                {"min_mcap": min_mcap_cr, "min_members": MIN_INDUSTRY_MEMBERS, "limit": limit},
            )
        ).all()
        industries = [
            {
                "industry": r.industry,
                "sector": r.sector,
                "members": int(r.members),
                "movers_1d": int(r.d1),
                "movers_5d": int(r.d5),
                "movers_10d": int(r.d10),
                "movers_20d": int(r.d20),
                "pct_10d": round(r.d10 * 100.0 / r.members, 1),
                # More distinct movers in the latest 5 sessions than the 5 before.
                "accelerating": r.d5 > (r.d10 - r.d5),
                "symbols": list(r.symbols),
            }
            for r in ind_rows
        ]
        asof = days[-1]["date"] if days else None
        movers = []
        if asof is not None:
            movers = [
                {
                    "symbol": r.symbol,
                    "industry": r.industry,
                    "pct": float(r.pct) if r.pct is not None else None,
                    "tag": r.tag,
                    "title": r.title,
                    "url": r.url,
                    "catalyst_date": r.event_date,
                    "note": _note(r),
                    "news_title": r.news_title,
                    "news_link": r.news_link,
                    "news_source": SOURCE_LABEL.get(r.news_source or "", r.news_source),
                    "prior_tag": r.prior_tag,
                    "prior_title": r.prior_title,
                    "prior_url": r.prior_url,
                    "prior_date": r.prior_date,
                    "prior_days": (asof - r.prior_date).days if r.prior_date else None,
                    "sector": r.sector,
                    "sector_news_title": r.sector_title,
                    "sector_news_link": r.sector_link,
                    "sector_news_source": SOURCE_LABEL.get(r.sector_source or "", r.sector_source),
                    # A group move: 4+ of the industry, and at least a fifth of it, burst today.
                    "group_move": (
                        f"{r.group_movers} of {r.group_members} in {r.industry} moved today"
                        if r.group_movers and r.group_movers >= 4 and r.group_movers * 5 >= r.group_members
                        else None
                    ),
                }
                for r in (
                    await self._session.execute(
                        _MOVERS, {"asof": asof, "min_mcap": min_mcap_cr, "limit": 14}
                    )
                ).all()
            ]
        return {
            "movers": movers,
            "asof": days[-1]["date"] if days else None,
            "days": days,
            "up_5d": sum(d["up"] for d in days[-5:]),
            "down_5d": sum(d["down"] for d in days[-5:]),
            "up_10d": sum(d["up"] for d in days[-10:]),
            "down_10d": sum(d["down"] for d in days[-10:]),
            "regime": _regime(days),
            "industries": industries,
            "formula": (
                "Burst = close up/down 4%+ on more volume than the previous day, "
                "at least 100k shares and Rs 1 Cr traded. Industries rank by the share of "
                f"members (market cap >= Rs {min_mcap_cr:.0f} Cr) with an up-burst in the "
                "last 10 sessions."
            ),
        }


def _f(v) -> float | None:
    return float(v) if v is not None else None


def _note(r) -> str | None:
    """Size of the catalyst behind a move, when the numbers exist."""
    if r.tag == "order":
        return order_note(_f(r.value_cr), _f(r.yearly_sales))
    if r.tag == "results" and r.q_sales is not None and r.ql_sales is not None:
        return results_note(results_growth(_f(r.q_sales), _f(r.ql_sales), _f(r.q_pat), _f(r.ql_pat)))
    return None


def _ratio(up: int, down: int) -> float:
    return up / max(down, 1)


def _regime(days: list[dict]) -> dict | None:
    """Tape read from burst counts alone (Bonde-style market monitor).

    favourable: 5-day and 10-day up/down ratios both >= 2
    hostile:    5-day ratio < 1 (more 4% breakdowns than breakouts this week)
    mixed:      anything else

    The labels describe what has just happened; they are not a go/stop signal.
    The combination study (combo_study.py) found forward returns were above
    average after hostile readings and below average after favourable ones.
    """
    if len(days) < 10:
        return None
    r5 = _ratio(sum(d["up"] for d in days[-5:]), sum(d["down"] for d in days[-5:]))
    r10 = _ratio(sum(d["up"] for d in days[-10:]), sum(d["down"] for d in days[-10:]))
    if r5 >= 2 and r10 >= 2:
        state, label = "favourable", "Breakouts are crowded"
    elif r5 < 1:
        state, label = "hostile", "Washed out"
    else:
        state, label = "mixed", "Mixed"
    return {"state": state, "label": label, "ratio_5d": round(r5, 2), "ratio_10d": round(r10, 2)}
