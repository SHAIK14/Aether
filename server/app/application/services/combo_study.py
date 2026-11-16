"""Combination study: does context turn a signal into an edge?

Builds one research frame (a row per liquid stock per session) from
daily_prices + signal_history, then measures what followed each setup,
split by market regime, group strength and how the stock was set up.

Three questions, in the trader's own order:
  1. Building  -- among high-RS names near their highs, what raises the odds
                  of a burst in the next 10 sessions?
  2. Burst     -- which +4% burst days follow through?
  3. Gap-up    -- which volume gap-ups (episodic-pivot candidates) follow through?

Conditions follow published rules: Stockbee (burst after a quiet day, not
after three up days), Qullamaggie (big prior move, tight consolidation, high
average daily range, gap-ups) and Minervini (trend template, tightness,
volume dry-up). Every result is reported for two periods so a pattern that
only worked in one of them is visible.

Pure pandas; no DB access here. See scripts/run_combo_study.py.
"""

from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from app.application.services.catalyst_quality import BIG_ORDER_PCT, SMALL_ORDER_PCT

from app.application.services.fuel import (
    BURST_MAX_PCT,
    BURST_MIN_PCT,
    BURST_MIN_TURNOVER_CR,
    BURST_MIN_VOLUME,
)
from app.application.services.signal_history import FLAGS

SPLIT = date(2024, 1, 1)  # earlier = period A, later = period B
MIN_TURNOVER_20D_CR = 5.0
MIN_GROUP_MEMBERS = 6
GROUP_RS_STRONG = 60.0
GROUP_HOT_SHARE = 0.30
NEAR_HIGH_PCT = -10.0
TIGHT_RATIO = 2.0  # 10-session closing range <= 2x the average daily range
VOL_DRY = 0.8  # 10-session avg volume <= 80% of the 50-session avg
GAP_MIN_PCT = 4.0
FWD = (5, 10, 20, 60)


def _per_symbol(g: pd.DataFrame) -> pd.DataFrame:
    c, o, h, lo = g["close"], g["open"], g["high"], g["low"]
    v = g["volume"].astype(float)
    pc = c.shift(1)
    pct = (c / pc.where(pc > 0) - 1.0) * 100.0
    out = pd.DataFrame({"symbol_id": g["symbol_id"].values, "d": g["trading_date"].values})

    hi252 = c.rolling(252, min_periods=120).max()
    out["off_high"] = ((c / hi252 - 1.0) * 100.0).values
    adr20 = ((h - lo) / c * 100.0).rolling(20).mean()
    tight10 = (c.rolling(10).max() - c.rolling(10).min()) / c * 100.0
    out["adr20"] = adr20.values
    out["tight_ratio"] = (tight10 / adr20.where(adr20 > 0)).values
    out["vol_dry"] = (v.rolling(10).mean() / v.rolling(50).mean()).values
    out["tv20"] = (g["raw_close"] * v / 1e7).rolling(20).mean().values
    out["run_3m"] = ((c / lo.rolling(63, min_periods=20).min() - 1.0) * 100.0).values

    burst = (
        pct.between(BURST_MIN_PCT, BURST_MAX_PCT)
        & (v > v.shift(1))
        & (v >= BURST_MIN_VOLUME)
        & (g["raw_close"] * v / 1e7 >= BURST_MIN_TURNOVER_CR)
    )
    drop = (
        pct.between(-BURST_MAX_PCT, -BURST_MIN_PCT)
        & (v > v.shift(1))
        & (v >= BURST_MIN_VOLUME)
        & (g["raw_close"] * v / 1e7 >= BURST_MIN_TURNOVER_CR)
    )
    out["burst"] = burst.values
    out["drop"] = drop.values
    out["burst_10d"] = burst.rolling(10, min_periods=1).max().astype(bool).values
    out["quiet_before"] = (pct.shift(1).abs() < 1.0).values
    out["up3_before"] = ((pct.shift(1) > 0) & (pct.shift(2) > 0) & (pct.shift(3) > 0)).values

    gap = (o / pc.where(pc > 0) - 1.0) * 100.0
    vol_mult = v / v.rolling(20).mean().shift(1)
    out["gap_pct"] = gap.values
    out["vol_mult"] = vol_mult.values
    out["gap_up"] = (
        gap.between(GAP_MIN_PCT, BURST_MAX_PCT) & (c >= o * 0.98) & (vol_mult >= 1.5)
    ).values

    for k in FWD:
        out[f"fwd{k}"] = ((c.shift(-k) / c - 1.0) * 100.0).values
    # Did a burst happen in the NEXT 10 sessions (today excluded)?
    out["burst_next10"] = (
        burst[::-1].rolling(10, min_periods=1).max()[::-1].shift(-1).fillna(0).astype(bool).values
    )
    # Best and worst the trade got within 5 sessions of a close entry.
    out["mfe5"] = ((h[::-1].rolling(5, min_periods=1).max()[::-1].shift(-1) / c - 1.0) * 100.0).values
    out["mae5"] = ((lo[::-1].rolling(5, min_periods=1).min()[::-1].shift(-1) / c - 1.0) * 100.0).values
    return out


CATALYST_WINDOW_DAYS = 5  # a filing this many calendar days before the move counts as its reason
CATALYST_TAGS = ("results", "order", "capex", "acquisition", "approval", "fund_raise")
BEATEN_OFF_HIGH = -30.0  # "beaten down": 30%+ under the high with RS below 50
BEATEN_RS = 50


def _attach_catalysts(df: pd.DataFrame, catalysts: pd.DataFrame | None) -> pd.DataFrame:
    """Adds c_<tag> (a tagged filing in the last few days), c_any, and has_cov
    (the session falls inside the period catalysts were collected for)."""
    for tag in CATALYST_TAGS:
        df[f"c_{tag}"] = False
    df["c_any"] = False
    df["has_cov"] = False
    for col in ("c_order_big", "c_order_mid", "c_order_small"):
        df[col] = False
    if catalysts is None or catalysts.empty:
        return df
    df["_d"] = pd.to_datetime(df["d"])
    cats = catalysts.assign(_e=pd.to_datetime(catalysts["event_date"]))
    df["has_cov"] = df["_d"] >= cats["_e"].min()
    df = df.sort_values("_d")
    for tag in CATALYST_TAGS:
        ev = cats.loc[cats["tag"] == tag, ["symbol_id", "_e"]].drop_duplicates().sort_values("_e")
        if ev.empty:
            continue
        hit = pd.merge_asof(
            df[["symbol_id", "_d"]],
            ev,
            left_on="_d",
            right_on="_e",
            by="symbol_id",
            tolerance=pd.Timedelta(days=CATALYST_WINDOW_DAYS),
        )
        df[f"c_{tag}"] = hit["_e"].notna().values
    df["c_any"] = df[[f"c_{t}" for t in CATALYST_TAGS]].any(axis=1)
    # Order wins split by size: the stated value as % of yearly sales.
    if "order_pct" in cats.columns:
        sized = cats.loc[(cats["tag"] == "order") & cats["order_pct"].notna()]
        for col, part in (
            ("c_order_big", sized.loc[sized["order_pct"] >= BIG_ORDER_PCT]),
            ("c_order_mid", sized.loc[(sized["order_pct"] >= SMALL_ORDER_PCT) & (sized["order_pct"] < BIG_ORDER_PCT)]),
            ("c_order_small", sized.loc[sized["order_pct"] < SMALL_ORDER_PCT]),
        ):
            ev = part[["symbol_id", "_e"]].drop_duplicates().sort_values("_e")
            if ev.empty:
                continue
            hit = pd.merge_asof(
                df[["symbol_id", "_d"]], ev, left_on="_d", right_on="_e", by="symbol_id",
                tolerance=pd.Timedelta(days=CATALYST_WINDOW_DAYS),
            )
            df[col] = hit["_e"].notna().values
    return df.drop(columns="_d")


def build_frame(
    prices: pd.DataFrame,
    signals: pd.DataFrame,
    industry: dict,
    catalysts: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """prices: symbol_id, trading_date, open/high/low/close (adjusted), raw_close,
    volume -- sorted by symbol then date. signals: signal_history rows."""
    feats = pd.concat(
        [_per_symbol(g) for _, g in prices.groupby("symbol_id", sort=False)], ignore_index=True
    )
    df = feats.merge(signals, on=["symbol_id", "d"], how="inner")
    df["industry"] = df["symbol_id"].map(industry)
    for name, bit in FLAGS.items():
        df[f"f_{name}"] = (df["flags"].astype(int) & bit) > 0
    df["ext_atr"] = df["ext_atr_x10"] / 10.0

    # Market regime per session, from burst counts across the whole frame.
    day = df.groupby("d").agg(up=("burst", "sum"), down=("drop", "sum"), above50=("f_above50", "mean"))
    day = day.sort_index()
    r5 = day["up"].rolling(5).sum() / day["down"].rolling(5).sum().clip(lower=1)
    r10 = day["up"].rolling(10).sum() / day["down"].rolling(10).sum().clip(lower=1)
    regime = pd.Series("mixed", index=day.index)
    regime[(r5 >= 2) & (r10 >= 2)] = "favourable"
    regime[r5 < 1] = "hostile"
    df["regime"] = df["d"].map(regime)
    df["breadth50"] = df["d"].map(day["above50"])

    # Group context per (industry, session).
    grp = df.groupby(["industry", "d"]).agg(
        g_n=("rs", "size"), g_rs=("rs", "median"), g_hot=("burst_10d", "mean")
    )
    df = df.join(grp, on=["industry", "d"])
    sized = df["g_n"] >= MIN_GROUP_MEMBERS
    df["group_strong"] = sized & (df["g_rs"] >= GROUP_RS_STRONG)
    df["group_hot"] = sized & (df["g_hot"] >= GROUP_HOT_SHARE)

    df["near_high"] = df["off_high"] >= NEAR_HIGH_PCT
    df["tight"] = df["tight_ratio"] <= TIGHT_RATIO
    df["dry"] = df["vol_dry"] <= VOL_DRY
    df["period"] = np.where(df["d"] < SPLIT, "A", "B")
    df["beaten"] = (df["off_high"] <= BEATEN_OFF_HIGH) & (df["rs"] < BEATEN_RS)
    df = df[df["tv20"] >= MIN_TURNOVER_20D_CR].reset_index(drop=True)
    return _attach_catalysts(df, catalysts).reset_index(drop=True)


def summarise(df: pd.DataFrame, mask: pd.Series, base: pd.Series) -> dict:
    """Stats for `mask` rows vs `base` rows, per period and overall."""
    out: dict = {}
    for label, sel in (("all", slice(None)), ("A", df["period"] == "A"), ("B", df["period"] == "B")):
        part = df[sel] if not isinstance(sel, slice) else df
        m = mask[part.index]
        b = base[part.index]
        hit, ref = part[m], part[b]
        row: dict = {"n": int(len(hit))}
        if len(hit) >= 30:
            for k in (5, 20, 60):
                col = f"fwd{k}"
                row[f"avg{k}"] = round(float(hit[col].clip(-100, 300).mean()), 2)
                row[f"med{k}"] = round(float(hit[col].median()), 2)
                row[f"edge{k}"] = round(
                    float(hit[col].clip(-100, 300).mean() - ref[col].clip(-100, 300).mean()), 2
                )
            row["win20"] = round(float((hit["fwd20"].dropna() > 0).mean() * 100), 1)
            row["burst_next10"] = round(float(hit["burst_next10"].mean() * 100), 1)
            row["base_burst_next10"] = round(float(ref["burst_next10"].mean() * 100), 1)
            row["mfe5"] = round(float(hit["mfe5"].median()), 2)
            row["mae5"] = round(float(hit["mae5"].median()), 2)
        out[label] = row
    return out


# ---------------------------------------------------------------------------
# Catalogue shown on /studies. Each entry: (key, section, label, rule, mask).
# ---------------------------------------------------------------------------

def _leader(df: pd.DataFrame) -> pd.Series:
    """High-RS name within 10% of its high, above the 50-day, not bursting today."""
    return (df["rs"] >= 80) & df["near_high"] & df["f_above50"] & ~df["burst"]


def catalogue(df: pd.DataFrame) -> list[tuple[str, str, str, str, pd.Series]]:
    fav = df["regime"] == "favourable"
    hostile = df["regime"] == "hostile"
    lead = _leader(df)
    burst = df["burst"]
    gap = df["gap_up"]
    hi_rs = df["rs"] >= 80
    b = "Building (before the burst)"
    m = "Burst day"
    g = "Gap-up on volume"
    c = "Context alone"
    return [
        ("lead", b, "Leader near its high", "RS ≥ 80, within 10% of the 252-session high, above the 50-day", lead),
        ("lead_hot", b, "… in a hot group", "30%+ of the industry had a burst in the last 10 sessions", lead & df["group_hot"]),
        ("lead_strong", b, "… in a strong group", "Industry median RS ≥ 60", lead & df["group_strong"]),
        ("lead_run", b, "… after a 30%+ run", "30%+ above its 3-month low", lead & (df["run_3m"] >= 30)),
        ("lead_rs90", b, "… with RS ≥ 90", "Top-decile relative strength", lead & (df["rs"] >= 90)),
        ("lead_adr", b, "… with ADR ≥ 4%", "Average daily range of 4% or more", lead & (df["adr20"] >= 4)),
        ("lead_tight", b, "… and tight", "10-session closing range ≤ 2× the average daily range", lead & df["tight"]),
        ("lead_loose", b, "… and not tight", "The same leaders without the tightness condition", lead & ~df["tight"]),
        ("lead_dry", b, "… tight with volume drying up", "Tight, and 10-session volume ≤ 80% of the 50-session average", lead & df["tight"] & df["dry"]),
        ("lead_squeeze", b, "… in a Bollinger squeeze", "Band width at a 6-month low", lead & df["f_bb_squeeze"]),
        ("lead_hostile", b, "… while breakouts are failing", "Market read: more 4% breakdowns than breakouts this week", lead & hostile),
        ("lead_fav", b, "… while breakouts are everywhere", "Market read: breakouts outnumber breakdowns 2:1 for two weeks", lead & fav),
        ("burst", m, "Any burst", "Up 4%+ on rising volume", burst),
        ("burst_lead", m, "Burst in a leader near its high", "RS ≥ 80 and within 10% of the high", burst & hi_rs & df["near_high"]),
        ("burst_strong", m, "Burst in a strong group", "Industry median RS ≥ 60", burst & df["group_strong"]),
        ("burst_weakgrp", m, "Burst outside a strong group", "Industry median RS below 60", burst & ~df["group_strong"]),
        ("burst_lowrs", m, "Burst in a laggard", "RS below 50", burst & (df["rs"] < 50)),
        ("burst_far", m, "Burst far below the high", "More than 25% under the 252-session high", burst & (df["off_high"] < -25)),
        ("burst_first", m, "First burst in 3 months", "No other burst day in the last 63 sessions", burst & (df["bursts_3m"] == 1)),
        ("burst_quiet", m, "Burst after a quiet day", "Previous session moved less than 1% (Stockbee's rule)", burst & df["quiet_before"]),
        ("burst_up3", m, "Burst after three up days", "Stockbee's rule says avoid these", burst & df["up3_before"]),
        ("burst_hostile", m, "Burst while breakouts are failing", "Market read hostile", burst & hostile),
        ("burst_fav", m, "Burst while breakouts are everywhere", "Market read favourable", burst & fav),
        ("gap", g, "Any gap-up", "Opens 4%+ higher, holds the open, 1.5× volume", gap),
        ("gap_high", g, "Gap-up near the high", "Within 10% of the 252-session high", gap & df["near_high"]),
        ("gap_lead", g, "Gap-up in a leader", "RS ≥ 80 before the gap", gap & hi_rs),
        ("gap_strong", g, "Gap-up in a strong group", "Industry median RS ≥ 60", gap & df["group_strong"]),
        ("gap_neglect", g, "Gap-up in a neglected stock", "RS below 60 before the gap (the classic episodic pivot)", gap & (df["rs"] < 60)),
        ("gap_big", g, "Gap of 8%+", "Opens 8% or more higher", gap & (df["gap_pct"] >= 8)),
        ("gap_vol", g, "Gap-up on 3× volume", "Volume three times the 20-session average", gap & (df["vol_mult"] >= 3)),
        *_catalyst_rows(df, burst, gap, hi_rs),
        ("ctx_hostile", c, "Any stock while breakouts are failing", "Market read hostile", hostile),
        ("ctx_fav", c, "Any stock while breakouts are everywhere", "Market read favourable", fav),
        ("ctx_strong", c, "Any stock in a strong group", "Industry median RS ≥ 60", df["group_strong"]),
        ("ctx_rs80", c, "Any stock with RS ≥ 80", "", hi_rs),
    ]


def _catalyst_rows(df: pd.DataFrame, burst: pd.Series, gap: pd.Series, hi_rs: pd.Series) -> list:
    """Moves split by the filing behind them. Only sessions inside catalyst
    coverage are used, so "no filing" really means none was made."""
    if not df["has_cov"].any():
        return []
    cov = df["has_cov"]
    why = "Why it moved (filing in the 5 days before)"
    turn = "Turnaround: beaten-down stock gaps up or bursts"
    move = (burst | gap) & cov
    beaten = df["beaten"] & cov
    none = ~df["c_any"]
    return [
        ("why_results", why, "Burst or gap-up on results", "Results filed in the last 5 days", move & df["c_results"]),
        ("why_order", why, "Burst or gap-up on an order win", "Order or contract announced", move & df["c_order"]),
        ("why_order_big", why, "Burst or gap-up on a large order", "Order worth 10%+ of the company's yearly sales", move & df["c_order_big"]),
        ("why_order_mid", why, "Burst or gap-up on a mid-size order", "Order worth 2% to 10% of yearly sales", move & df["c_order_mid"]),
        ("why_order_small", why, "Burst or gap-up on a small order", "Order worth under 2% of yearly sales", move & df["c_order_small"]),
        ("why_order_big_any", why, "Large order, move or not", "The 5 days after an order worth 10%+ of yearly sales", cov & df["c_order_big"]),
        ("why_capex", why, "Burst or gap-up on expansion", "Capacity addition or new plant announced", move & df["c_capex"]),
        ("why_deal", why, "Burst or gap-up on a deal", "Acquisition, merger or stake announced", move & df["c_acquisition"]),
        ("why_fund", why, "Burst or gap-up on a fund raise", "QIP, preferential or rights issue announced", move & df["c_fund_raise"]),
        ("why_none", why, "Burst or gap-up with no filing", "Nothing tagged in the last 5 days", move & none),
        ("why_gap_results", why, "Gap-up on results", "Opens 4%+ higher on 1.5× volume after results", gap & cov & df["c_results"]),
        ("why_gap_results_lead", why, "Gap-up on results in a leader", "RS ≥ 80 before the gap", gap & cov & df["c_results"] & hi_rs),
        ("why_gap_none", why, "Gap-up with no filing", "", gap & cov & none),
        ("turn_gap_results", turn, "Beaten-down gap-up on results", "30%+ under the high, RS below 50, results just filed", gap & beaten & df["c_results"]),
        ("turn_move_cat", turn, "Beaten-down burst or gap-up with any catalyst", "Results, order, expansion, deal, approval or fund raise", move & beaten & df["c_any"]),
        ("turn_move_none", turn, "Beaten-down burst or gap-up with no filing", "The move has no announced reason", move & beaten & none),
        ("turn_any", turn, "Any beaten-down stock", "Control group: no move required", beaten),
    ]


def run(df: pd.DataFrame) -> dict:
    base = pd.Series(True, index=df.index)
    rows = []
    for key, section, label, rule, mask in catalogue(df):
        # Catalyst rows are judged against the sessions catalysts exist for.
        ref = df["has_cov"] if key.startswith(("why_", "turn_")) else base
        stats = summarise(df, mask, ref)
        a, b = stats["A"], stats["B"]
        # "Holds" = beat the baseline in both periods at both horizons.
        holds = all(p.get(k, -1) > 0 for p in (a, b) for k in ("edge20", "edge60"))
        fails = all(p.get(k, 1) < 0 for p in (a, b) for k in ("edge20", "edge60"))
        rows.append(
            {
                "key": key,
                "section": section,
                "label": label,
                "rule": rule,
                "verdict": "holds" if holds else "fails" if fails else "mixed",
                **stats,
            }
        )
    return {
        "asof": df["d"].max().isoformat(),
        "start": df["d"].min().isoformat(),
        "split": SPLIT.isoformat(),
        "rows_total": int(len(df)),
        "combos": rows,
        "methodology": (
            "One row per stock per session with 20-session average turnover of at least Rs "
            f"{MIN_TURNOVER_20D_CR:.0f} Cr. Edge = average forward return of the setup minus the "
            "average of every liquid stock-day in the same period, in percentage points. "
            f"Period A is before {SPLIT:%b %Y}, period B after. 'Holds' means the edge was positive "
            "in both periods at 20 and 60 sessions. Every day a condition is true counts, so "
            "holding periods overlap heavily. No costs, slippage or stops. Industry membership "
            "is today's, applied to the past."
        ),
    }
