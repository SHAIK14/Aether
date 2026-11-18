"""Which tested setups does this stock match right now?

matches() is pure: it returns study keys from combo_study.py's catalogue, most
specific first. setup_matches() adds each key's numbers from the stored study
(study_cache), so the stock page quotes the track record instead of an opinion.
Same definitions as the study: leader = RS >= 80 within 10% of the high;
beaten = 30%+ under the high with RS < 50.
"""

from __future__ import annotations

import json

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

HOT_GROUP_PCT = 30.0
LABELS = {
    "why_gap_results_lead": "Gap-up on results in a leader",
    "why_gap_results": "Gap-up on results",
    "burst_lead": "Burst today in a leader near its high",
    "lead_hot": "Leader near its high in a hot group",
    "lead_rs90": "Leader near its high with RS 90+",
    "lead": "Leader near its high",
    "turn_move_cat": "Beaten-down stock moving on a catalyst",
    "burst_lowrs": "Burst in a laggard",
    "burst_far": "Burst far below the high",
}


def matches(
    *,
    rs: int | None,
    pct_from_high: float | None,
    above_sma50: bool,
    group_hot_pct: float | None = None,
    burst_today: bool = False,
    gap_today: bool = False,
    results_recent: bool = False,
    catalyst_recent: bool = False,
) -> list[str]:
    if rs is None or pct_from_high is None:
        return []
    off = abs(min(pct_from_high, 0.0))
    leader = rs >= 80 and off <= 10
    beaten = off >= 30 and rs < 50
    out: list[str] = []
    if gap_today and results_recent:
        out.append("why_gap_results_lead" if rs >= 80 else "why_gap_results")
    if leader and burst_today:
        out.append("burst_lead")
    if leader and above_sma50:
        if group_hot_pct is not None and group_hot_pct >= HOT_GROUP_PCT:
            out.append("lead_hot")
        elif rs >= 90:
            out.append("lead_rs90")
        else:
            out.append("lead")
    if beaten and (burst_today or gap_today) and catalyst_recent:
        out.append("turn_move_cat")
    elif burst_today and rs < 50:
        out.append("burst_lowrs")
    elif burst_today and off >= 25:
        out.append("burst_far")
    return out


_FACTS = text(
    """
    SELECT
      EXISTS (SELECT 1 FROM stock_events e WHERE e.symbol_id = :sid AND e.event_date = :asof AND e.kind = 'burst_up') AS burst,
      EXISTS (SELECT 1 FROM stock_events e WHERE e.symbol_id = :sid AND e.event_date = :asof AND e.kind = 'gap_up') AS gap,
      EXISTS (SELECT 1 FROM catalysts c WHERE c.symbol_id = :sid AND c.tag = 'results'
              AND c.event_date BETWEEN CAST(:asof AS date) - 5 AND CAST(:asof AS date)) AS results,
      EXISTS (SELECT 1 FROM catalysts c WHERE c.symbol_id = :sid
              AND c.tag IN ('results', 'order', 'capex', 'acquisition', 'approval', 'fund_raise')
              AND c.event_date BETWEEN CAST(:asof AS date) - 5 AND CAST(:asof AS date)) AS catalyst,
      (SELECT payload->'combos' FROM study_cache WHERE key = 'combo_study') AS combos
    """
)


async def setup_matches(
    session: AsyncSession, symbol_id, asof, *, rs, pct_from_high, above_sma50, group_hot_pct
) -> list[dict]:
    if asof is None:
        return []
    f = (await session.execute(_FACTS, {"sid": symbol_id, "asof": asof})).one()
    keys = matches(
        rs=rs, pct_from_high=pct_from_high, above_sma50=above_sma50, group_hot_pct=group_hot_pct,
        burst_today=f.burst, gap_today=f.gap, results_recent=f.results, catalyst_recent=f.catalyst,
    )
    combos = f.combos if not isinstance(f.combos, str) else json.loads(f.combos)
    stats = {c["key"]: c for c in (combos or [])}
    out = []
    for k in keys:
        c = stats.get(k)
        a = (c or {}).get("all") or {}
        if not a:
            continue
        out.append(
            {
                "key": k,
                "label": LABELS[k],
                "edge60": a.get("edge60"),
                "win20": a.get("win20"),
                "cases": a.get("n"),
                "verdict": c.get("verdict"),
                # good = beat the average in both halves of the history; bad = lagged it overall.
                "tone": "good" if c.get("verdict") == "holds" and (a.get("edge60") or 0) > 0
                else "bad" if (a.get("edge60") or 0) < 0 else "neutral",
            }
        )
    return out
