"""signal_history: the compact per-day signal row kept for years.

Two writers, same definitions:
  * nightly  -- copy today's daily_metrics row (append_from_metrics)
  * backfill -- recompute the whole past from daily_prices, vectorised
                (build_history_frame; used by scripts/build_signal_history.py)

VCP is not vectorised, so `vcp_ready` is only set on rows written nightly.
The RS-line flags need Nifty 500 closes, which start in July 2023.
"""

from __future__ import annotations

from datetime import date

import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.daily_metrics_service import (
    LOOKBACK_CALENDAR_DAYS,
    MIN_BARS_FOR_RS,
    RS_SHORT_WINDOW,
    RS_WEIGHTS,
    RS_WINDOWS,
)
from app.application.services.fuel import (
    BURST_MAX_PCT,
    BURST_MIN_PCT,
    BURST_MIN_TURNOVER_CR,
    BURST_MIN_VOLUME,
    BURST_WINDOW,
    RS_LINE_MIN_POINTS,
    RS_LINE_WINDOW,
)

FLAGS = {
    "above50": 1 << 0,
    "above200": 1 << 1,
    "trend_stack": 1 << 2,
    "sma150_rising": 1 << 3,
    "burst": 1 << 4,
    "pocket_pivot": 1 << 5,
    "bb_squeeze": 1 << 6,
    "stage2": 1 << 7,
    "rs_line_high": 1 << 8,
    "rs_line_leads": 1 << 9,
    "vcp_ready": 1 << 10,
}

EXT_CLAMP = 3000  # ext_atr_x10 stays inside smallint

_APPEND = text(
    f"""
    INSERT INTO signal_history (symbol_id, d, rs, rs_1m, rs_chg_1m, ext_atr_x10, bursts_3m, flags)
    SELECT symbol_id, asof_date, rs_rating, rs_1m, rs_chg_1m,
           GREATEST(-{EXT_CLAMP}, LEAST({EXT_CLAMP}, round(ext_atr * 10)))::smallint,
           bursts_3m,
           ( COALESCE(close > sma_50, false)::int * {FLAGS["above50"]}
           + COALESCE(close > sma_200, false)::int * {FLAGS["above200"]}
           + COALESCE(sma_50 > sma_150 AND sma_150 > sma_200, false)::int * {FLAGS["trend_stack"]}
           + COALESCE(sma150_rising, false)::int * {FLAGS["sma150_rising"]}
           + (COALESCE(days_since_burst, -1) = 0)::int * {FLAGS["burst"]}
           + COALESCE(pocket_pivot, false)::int * {FLAGS["pocket_pivot"]}
           + COALESCE(bb_squeeze, false)::int * {FLAGS["bb_squeeze"]}
           + (COALESCE(stage2_days_since, -1) = 0)::int * {FLAGS["stage2"]}
           + COALESCE(rs_line_high, false)::int * {FLAGS["rs_line_high"]}
           + COALESCE(rs_line_leads, false)::int * {FLAGS["rs_line_leads"]}
           + COALESCE(vcp_ready, false)::int * {FLAGS["vcp_ready"]} )::smallint
    FROM daily_metrics
    WHERE asof_date = :asof AND rs_rating IS NOT NULL
    ON CONFLICT ON CONSTRAINT pk_signal_history DO UPDATE SET
        rs = EXCLUDED.rs, rs_1m = EXCLUDED.rs_1m, rs_chg_1m = EXCLUDED.rs_chg_1m,
        ext_atr_x10 = EXCLUDED.ext_atr_x10, bursts_3m = EXCLUDED.bursts_3m,
        flags = EXCLUDED.flags
    """
)


async def append_from_metrics(session: AsyncSession, asof: date) -> int:
    """Nightly: one history row per stock from today's daily_metrics."""
    result = await session.execute(_APPEND, {"asof": asof})
    await session.commit()
    return result.rowcount or 0


def _per_symbol(g: pd.DataFrame, bench: pd.Series | None) -> pd.DataFrame:
    """All per-stock series for one symbol's own bars (same bar-count
    semantics as daily_metrics_service)."""
    c, h, lo, v = g["close"], g["high"], g["low"], g["volume"].astype(float)
    pc = c.shift(1)
    out = pd.DataFrame({"symbol_id": g["symbol_id"].values, "d": g["trading_date"].values})
    idx = c.index
    days = pd.to_datetime(g["trading_date"])

    def within(k: int) -> pd.Series:
        """True where the bar k bars back is inside the nightly job's lookback
        window -- i.e. the nightly job would have had at least k+1 bars. Keeps
        thinly traded names (long gaps between bars) identical to nightly."""
        return (days - days.shift(k)).dt.days <= LOOKBACK_CALENDAR_DAYS

    def rs_raw_at(offset: int) -> pd.Series:
        """RS raw score as of `offset` bars ago, using only bars inside today's
        lookback window (matches _rs_raw on the nightly job's sliced series)."""
        base = c.shift(offset) if offset else c
        weighted = pd.Series(0.0, index=idx)
        wsum = pd.Series(0.0, index=idx)
        for window, weight in zip(RS_WINDOWS, RS_WEIGHTS, strict=True):
            past = c.shift(offset + window)
            ok = (past > 0) & within(offset + window)
            weighted += (base / past - 1.0).where(ok, 0.0) * weight
            wsum += ok * weight
        return (weighted / wsum).where((wsum > 0) & within(offset + MIN_BARS_FOR_RS))

    out["rs_raw"] = rs_raw_at(0).values
    out["rs_raw_prev"] = rs_raw_at(RS_SHORT_WINDOW).values
    out["ret_1m"] = (c / c.shift(RS_SHORT_WINDOW) - 1.0).where(within(RS_SHORT_WINDOW)).values

    sma50 = c.rolling(50).mean().where(within(49))
    sma150 = c.rolling(150).mean().where(within(149))
    sma200 = c.rolling(200).mean().where(within(199))
    tr = pd.concat([h - lo, (h - pc).abs(), (lo - pc).abs()], axis=1).max(axis=1)
    atr14 = tr.where(pc.notna()).rolling(14).mean().where(within(14))
    out["ext_atr"] = ((c - sma50) / atr14.where(atr14 > 0)).values

    pct = (c / pc.where(pc > 0) - 1.0) * 100.0
    pv = v.shift(1)
    burst = (
        pct.between(BURST_MIN_PCT, BURST_MAX_PCT)
        & (v > pv)
        & (v >= BURST_MIN_VOLUME)
        & (c * v / 1e7 >= BURST_MIN_TURNOVER_CR)
    )
    out["bursts_3m"] = burst.astype(int).rolling(BURST_WINDOW, min_periods=1).sum().values

    chg = c - pc
    down_vol_max = v.where(chg < 0).rolling(10, min_periods=1).max().shift(1)
    pocket = (chg > 0) & (v > down_vol_max)

    ma20 = c.rolling(20).mean()
    width = 4.0 * c.rolling(20).std() / ma20 * 100.0
    squeeze = (width <= width.rolling(126, min_periods=20).quantile(0.10)) & within(39)

    stack = (c > sma50) & (c > sma150) & (c > sma200)
    avg_vol = v.rolling(20).mean().shift(1)
    stage2 = stack & ~stack.shift(1, fill_value=False) & (v >= 1.5 * avg_vol) & within(229)

    flags = (
        (c > sma50) * FLAGS["above50"]
        + (c > sma200) * FLAGS["above200"]
        + ((sma50 > sma150) & (sma150 > sma200)) * FLAGS["trend_stack"]
        + ((sma150 > c.rolling(150).mean().shift(20)) & within(169)) * FLAGS["sma150_rising"]
        + burst * FLAGS["burst"]
        + pocket * FLAGS["pocket_pivot"]
        + squeeze * FLAGS["bb_squeeze"]
        + stage2 * FLAGS["stage2"]
    ).astype(int)

    if bench is not None:
        b = g["trading_date"].map(bench)
        has = b.notna() & (b > 0)
        # Rolling windows run over the sessions both series have.
        cc, bb = c[has], b[has]
        ratio = cc / bb
        at_high = ratio >= ratio.rolling(RS_LINE_WINDOW, min_periods=RS_LINE_MIN_POINTS).max()
        leads = at_high & (cc < cc.rolling(RS_LINE_WINDOW, min_periods=RS_LINE_MIN_POINTS).max())
        flags = flags.add(at_high.reindex(idx, fill_value=False) * FLAGS["rs_line_high"])
        flags = flags.add(leads.reindex(idx, fill_value=False) * FLAGS["rs_line_leads"])
    out["flags"] = flags.values
    return out


def _rank_1_99(s: pd.Series) -> pd.Series:
    return (s.rank(method="average", pct=True) * 98 + 1).round().clip(1, 99)


def build_history_frame(prices: pd.DataFrame, bench: dict[date, float] | None) -> pd.DataFrame:
    """prices: symbol_id, trading_date, close, high, low, volume (adjusted),
    sorted by symbol then date. Returns rows ready for signal_history."""
    bench_s = pd.Series(bench) if bench else None
    parts = [_per_symbol(g, bench_s) for _, g in prices.groupby("symbol_id", sort=False)]
    df = pd.concat(parts, ignore_index=True)
    by_day = df.groupby("d", sort=False)
    df["rs"] = by_day["rs_raw"].transform(_rank_1_99)
    df["rs_1m"] = by_day["ret_1m"].transform(_rank_1_99)
    df["rs_prev"] = by_day["rs_raw_prev"].transform(_rank_1_99)
    df["rs_chg_1m"] = df["rs"] - df["rs_prev"]
    df["ext_atr_x10"] = (df["ext_atr"] * 10).round().clip(-EXT_CLAMP, EXT_CLAMP)
    df = df[df["rs"].notna()].sort_values(["d", "symbol_id"])
    return df[["symbol_id", "d", "rs", "rs_1m", "rs_chg_1m", "ext_atr_x10", "bursts_3m", "flags"]]
