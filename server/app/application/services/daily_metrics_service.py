"""Compute IBD-style RS Rating + EMA/SMA snapshots into daily_metrics."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Callable
from uuid import UUID, uuid4

import pandas as pd
from sqlalchemy import delete, or_, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.fuel import (
    DOWN_CAPTURE_WINDOW,
    count_bursts,
    down_capture,
    rs_line_state,
)
from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    IndexPriceModel,
    SymbolMetaModel,
)

ProgressFn = Callable[[str], None]

# IBD-style lookbacks (trading sessions) and weights
RS_WINDOWS = (63, 126, 189, 252)
RS_WEIGHTS = (0.40, 0.20, 0.20, 0.20)
MIN_BARS_FOR_RS = 63
LOOKBACK_CALENDAR_DAYS = 420  # ~14 months calendar to cover 252 sessions
METRICS_RETENTION_SESSIONS = 30
# Benchmark for the RS line and down-capture reads.
BENCHMARK_CODE = "NIFTY500"
RS_SHORT_WINDOW = 21
RUN_WINDOW = 63


@dataclass(frozen=True, slots=True)
class DailyMetricsComputeResult:
    asof_date: date
    symbols_scored: int
    symbols_with_rs: int
    rows_upserted: int


class DailyMetricsComputeService:
    """Nightly batch: RS 1–99 + EMA20/50 + SMA50/200 + peer rank."""

    def __init__(
        self,
        session: AsyncSession,
        sync_runs: SyncRunRepository,
        *,
        # asyncpg caps a statement at 32,767 bind parameters (~37 per row here).
        upsert_chunk: int = 500,
        on_progress: ProgressFn | None = None,
    ) -> None:
        self._session = session
        self._sync_runs = sync_runs
        self._chunk = upsert_chunk
        self._progress = on_progress or (lambda _m: None)

    async def compute(self, asof_date: date | None = None) -> DailyMetricsComputeResult:
        run = await self._sync_runs.create(SyncJobType.DAILY_METRICS.value)
        await self._session.commit()
        try:
            asof = asof_date or await self._latest_price_date()
            if asof is None:
                raise ValueError("No daily_prices — ingest EOD first")

            start = asof - timedelta(days=LOOKBACK_CALENDAR_DAYS)
            self._progress(f"asof={asof} loading closes from {start} …")
            closes = await self._load_closes(start, asof)
            if closes.empty:
                raise ValueError(f"No price rows on/before {asof}")

            meta = await self._load_industry_map()
            self._progress(f"computing RS/MA for {closes['symbol_id'].nunique()} symbols …")
            bench = await self._load_benchmark(start, asof)
            rows = _compute_metric_rows(closes, asof, meta, bench)
            with_rs = sum(1 for r in rows if r.get("rs_rating") is not None)
            self._progress(f"upserting {len(rows):,} metric rows ({with_rs} with RS) …")

            upserted = 0
            for i in range(0, len(rows), self._chunk):
                chunk = rows[i : i + self._chunk]
                upserted += await self._upsert(chunk)
                await self._session.commit()
                if (i // self._chunk) % 10 == 0:
                    processed = min(i + len(chunk), len(rows))
                    self._progress(f"  processed {processed:,}/{len(rows):,}")

            await self._prune_history()
            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return DailyMetricsComputeResult(
                asof_date=asof,
                symbols_scored=len(rows),
                symbols_with_rs=with_rs,
                rows_upserted=upserted,
            )
        except Exception as exc:
            await self._session.rollback()
            try:
                await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                await self._session.commit()
            except Exception:
                await self._session.rollback()
            raise

    async def _latest_price_date(self) -> date | None:
        result = await self._session.execute(
            text("SELECT MAX(trading_date) FROM daily_prices")
        )
        return result.scalar_one_or_none()

    async def _load_closes(self, start: date, asof: date) -> pd.DataFrame:
        # Split/bonus/rights/div-adjusted: close * adj_factor (1.0 when no actions).
        # High/low/open adjusted the same way so ATR/gap math stays on a consistent basis.
        adj_close = (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close")
        adj_high = (DailyPriceModel.high * DailyPriceModel.adj_factor).label("high")
        adj_low = (DailyPriceModel.low * DailyPriceModel.adj_factor).label("low")
        adj_open = (DailyPriceModel.open * DailyPriceModel.adj_factor).label("open")
        stmt = (
            select(
                DailyPriceModel.symbol_id,
                DailyPriceModel.trading_date,
                adj_close,
                adj_high,
                adj_low,
                adj_open,
                DailyPriceModel.volume,
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= asof)
            .order_by(DailyPriceModel.symbol_id, DailyPriceModel.trading_date)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        cols = ["symbol_id", "trading_date", "close", "high", "low", "open", "volume"]
        if not rows:
            return pd.DataFrame(columns=cols)
        df = pd.DataFrame(rows, columns=cols)
        for c in ("close", "high", "low", "open"):
            df[c] = df[c].astype(float)
        df["volume"] = df["volume"].fillna(0).astype(int)
        return df

    async def _load_industry_map(self) -> dict[UUID, str | None]:
        stmt = select(SymbolMetaModel.symbol_id, SymbolMetaModel.industry)
        result = await self._session.execute(stmt)
        return {row.symbol_id: row.industry for row in result.all()}

    async def _load_benchmark(self, start: date, asof: date) -> dict[date, float]:
        stmt = (
            select(IndexPriceModel.trading_date, IndexPriceModel.close)
            .where(IndexPriceModel.code == BENCHMARK_CODE)
            .where(IndexPriceModel.trading_date >= start)
            .where(IndexPriceModel.trading_date <= asof)
        )
        result = await self._session.execute(stmt)
        return {d: float(c) for d, c in result.all() if c is not None}

    async def _upsert(self, rows: list[dict]) -> int:
        if not rows:
            return 0
        stmt = insert(DailyMetricsModel).values(rows)
        columns = (
            "rs_rating",
            "rs_raw",
            "ema_20",
            "ema_50",
            "sma_50",
            "sma_150",
            "updown_vol_ratio_50",
            "atr14",
            "no_demand",
            "no_supply",
            "pocket_pivot",
            "buyable_gap_up",
            "bb_width_pct",
            "bb_squeeze",
            "sma_200",
            "sma150_rising",
            "vcp_contractions",
            "vcp_ready",
            "stage2_breakout_recent",
            "stage2_days_since",
            "rs_1m",
            "rs_chg_1m",
            "rs_line_high",
            "rs_line_leads",
            "ext_atr",
            "bursts_3m",
            "days_since_burst",
            "run_pct",
            "down_capture",
            "peer_rank",
            "peer_count",
            "close",
            "acc_dis",
            "acc_dis_ratio",
        )
        changed = or_(
            *(getattr(DailyMetricsModel, name).is_distinct_from(getattr(stmt.excluded, name)) for name in columns)
        )
        stmt = stmt.on_conflict_do_update(
            constraint="uq_daily_metrics_asof_symbol",
            set_={name: getattr(stmt.excluded, name) for name in columns},
            where=changed,
        )
        result = await self._session.execute(stmt)
        return result.rowcount or 0

    async def _prune_history(self) -> int:
        cutoff = (
            await self._session.execute(
                select(DailyMetricsModel.asof_date)
                .distinct()
                .order_by(DailyMetricsModel.asof_date.desc())
                .offset(METRICS_RETENTION_SESSIONS - 1)
                .limit(1)
            )
        ).scalar_one_or_none()
        if cutoff is None:
            return 0
        result = await self._session.execute(
            delete(DailyMetricsModel).where(DailyMetricsModel.asof_date < cutoff)
        )
        return result.rowcount or 0


def _compute_metric_rows(
    closes: pd.DataFrame,
    asof: date,
    industry_map: dict[UUID, str | None],
    bench: dict[date, float] | None = None,
) -> list[dict]:
    from app.application.services.acc_dis import acc_dis_from_series

    records: list[dict] = []
    for symbol_id, g in closes.groupby("symbol_id", sort=False):
        g = g.sort_values("trading_date")
        if g.empty or g["trading_date"].iloc[-1] != asof:
            # require a bar on asof date
            continue
        prices = g["close"].to_numpy(dtype=float)
        highs = g["high"].to_numpy(dtype=float) if "high" in g.columns else prices
        lows = g["low"].to_numpy(dtype=float) if "low" in g.columns else prices
        opens = g["open"].to_numpy(dtype=float) if "open" in g.columns else prices
        vols = (
            g["volume"].fillna(0).astype(int).tolist()
            if "volume" in g.columns
            else [0] * len(prices)
        )
        n = len(prices)
        close = float(prices[-1])

        ema_20 = _last_ema(prices, 20) if n >= 20 else None
        ema_50 = _last_ema(prices, 50) if n >= 50 else None
        sma_50 = float(prices[-50:].mean()) if n >= 50 else None
        sma_150 = float(prices[-150:].mean()) if n >= 150 else None
        sma_200 = float(prices[-200:].mean()) if n >= 200 else None

        rs_raw = _rs_raw(prices) if n >= MIN_BARS_FOR_RS else None
        letter, ratio = acc_dis_from_series(list(prices), vols)
        updown_ratio = _updown_vol_ratio(prices, vols)
        atr14 = _atr14(highs, lows, prices)
        no_demand, no_supply = _no_demand_supply(prices, vols)
        pocket_pivot = _pocket_pivot(prices, vols)
        buyable_gap_up = _buyable_gap_up(opens, prices, atr14)
        bb_width_pct, bb_squeeze = _bb_squeeze(prices)
        sma150_rising = _sma_rising(prices)
        vcp_contractions, vcp_final_leg_pct = _vcp_contractions(highs, lows, vols)
        vcp_ready = (
            vcp_contractions >= 2 and vcp_final_leg_pct is not None and vcp_final_leg_pct < 10
            if vcp_contractions
            else False
        )
        stage2_breakout_recent, stage2_days_since = _stage2_transition(prices, vols)

        # Early-leader + fuel reads (fuel.py).
        rs_raw_prev = (
            _rs_raw(prices[:-RS_SHORT_WINDOW]) if n - RS_SHORT_WINDOW >= MIN_BARS_FOR_RS + 1 else None
        )
        ret_1m = (
            close / float(prices[-RS_SHORT_WINDOW - 1]) - 1.0
            if n > RS_SHORT_WINDOW and prices[-RS_SHORT_WINDOW - 1] > 0
            else None
        )
        ext_atr = (close - sma_50) / atr14 if sma_50 is not None and atr14 else None
        bursts_3m, days_since_burst = count_bursts(prices, vols)
        low_3m = float(lows[-RUN_WINDOW:].min()) if n >= 20 else None
        run_pct = (close / low_3m - 1.0) * 100.0 if low_3m and low_3m > 0 else None
        rs_line_high, rs_line_leads, down_cap = _benchmark_reads(
            g["trading_date"].tolist(), prices, bench
        )

        records.append(
            {
                "symbol_id": symbol_id,
                "close": close,
                "atr14": atr14,
                "no_demand": no_demand,
                "no_supply": no_supply,
                "pocket_pivot": pocket_pivot,
                "buyable_gap_up": buyable_gap_up,
                "bb_width_pct": bb_width_pct,
                "bb_squeeze": bb_squeeze,
                "ema_20": ema_20,
                "ema_50": ema_50,
                "sma_50": sma_50,
                "sma_150": sma_150,
                "sma_200": sma_200,
                "sma150_rising": sma150_rising,
                "vcp_contractions": vcp_contractions,
                "vcp_ready": vcp_ready,
                "stage2_breakout_recent": stage2_breakout_recent,
                "stage2_days_since": stage2_days_since,
                "rs_raw_prev": rs_raw_prev,
                "ret_1m": ret_1m,
                "rs_line_high": rs_line_high,
                "rs_line_leads": rs_line_leads,
                "ext_atr": ext_atr,
                "bursts_3m": bursts_3m,
                "days_since_burst": days_since_burst,
                "run_pct": run_pct,
                "down_capture": down_cap,
                "updown_vol_ratio_50": updown_ratio,
                "rs_raw": rs_raw,
                "industry": industry_map.get(symbol_id),
                "acc_dis": letter,
                "acc_dis_ratio": float(ratio) if ratio is not None else None,
            }
        )

    if not records:
        return []

    df = pd.DataFrame(records)
    # Universe percentile → 1..99
    scored = df["rs_raw"].notna()
    df["rs_rating"] = pd.NA
    if scored.any():
        ranks = df.loc[scored, "rs_raw"].rank(method="average", pct=True)
        df.loc[scored, "rs_rating"] = (ranks * 98 + 1).round().clip(1, 99).astype(int)

    # Same percentile scale for the 21-session return (short-term RS) and for
    # the RS score as it stood 21 sessions ago (to read RS change over a month).
    df["rs_1m"] = _pct_rank_1_99(df["ret_1m"])
    df["rs_prev"] = _pct_rank_1_99(df["rs_raw_prev"])
    both = df["rs_rating"].notna() & df["rs_prev"].notna()
    df["rs_chg_1m"] = pd.NA
    df.loc[both, "rs_chg_1m"] = df.loc[both, "rs_rating"].astype(int) - df.loc[both, "rs_prev"].astype(int)

    # Peer rank within industry by RS (1 = best)
    df["peer_rank"] = pd.NA
    df["peer_count"] = pd.NA
    for _industry, ig in df.groupby("industry", dropna=False):
        idx = ig.index
        sub = ig["rs_rating"]
        valid = sub.notna()
        count = int(valid.sum())
        if count == 0:
            continue
        # higher RS = better → rank 1
        peer = sub[valid].rank(method="min", ascending=False).astype(int)
        df.loc[peer.index, "peer_rank"] = peer
        df.loc[idx, "peer_count"] = count

    out: list[dict] = []
    for row in df.itertuples(index=False):
        out.append(
            {
                "id": uuid4(),
                "asof_date": asof,
                "symbol_id": row.symbol_id,
                "rs_rating": int(row.rs_rating) if pd.notna(row.rs_rating) else None,
                "rs_raw": _dec8(row.rs_raw) if pd.notna(row.rs_raw) else None,
                "ema_20": _dec4(row.ema_20) if pd.notna(row.ema_20) else None,
                "ema_50": _dec4(row.ema_50) if pd.notna(row.ema_50) else None,
                "sma_50": _dec4(row.sma_50) if pd.notna(row.sma_50) else None,
                "sma_150": _dec4(row.sma_150) if pd.notna(row.sma_150) else None,
                "updown_vol_ratio_50": (
                    _dec4(row.updown_vol_ratio_50) if pd.notna(row.updown_vol_ratio_50) else None
                ),
                "atr14": _dec4(row.atr14) if pd.notna(row.atr14) else None,
                "no_demand": bool(row.no_demand) if pd.notna(row.no_demand) else None,
                "no_supply": bool(row.no_supply) if pd.notna(row.no_supply) else None,
                "pocket_pivot": bool(row.pocket_pivot) if pd.notna(row.pocket_pivot) else None,
                "buyable_gap_up": bool(row.buyable_gap_up) if pd.notna(row.buyable_gap_up) else None,
                "bb_width_pct": _dec4(row.bb_width_pct) if pd.notna(row.bb_width_pct) else None,
                "bb_squeeze": bool(row.bb_squeeze) if pd.notna(row.bb_squeeze) else None,
                "sma_200": _dec4(row.sma_200) if pd.notna(row.sma_200) else None,
                "sma150_rising": bool(row.sma150_rising) if pd.notna(row.sma150_rising) else None,
                "vcp_contractions": int(row.vcp_contractions) if pd.notna(row.vcp_contractions) else None,
                "vcp_ready": bool(row.vcp_ready) if pd.notna(row.vcp_ready) else None,
                "stage2_breakout_recent": (
                    bool(row.stage2_breakout_recent) if pd.notna(row.stage2_breakout_recent) else None
                ),
                "stage2_days_since": (
                    int(row.stage2_days_since) if pd.notna(row.stage2_days_since) else None
                ),
                "rs_1m": int(row.rs_1m) if pd.notna(row.rs_1m) else None,
                "rs_chg_1m": int(row.rs_chg_1m) if pd.notna(row.rs_chg_1m) else None,
                "rs_line_high": bool(row.rs_line_high) if pd.notna(row.rs_line_high) else None,
                "rs_line_leads": bool(row.rs_line_leads) if pd.notna(row.rs_line_leads) else None,
                "ext_atr": _dec2(row.ext_atr) if pd.notna(row.ext_atr) else None,
                "bursts_3m": int(row.bursts_3m) if pd.notna(row.bursts_3m) else None,
                "days_since_burst": (
                    int(row.days_since_burst) if pd.notna(row.days_since_burst) else None
                ),
                "run_pct": _dec2(row.run_pct) if pd.notna(row.run_pct) else None,
                "down_capture": _dec2(row.down_capture) if pd.notna(row.down_capture) else None,
                "peer_rank": int(row.peer_rank) if pd.notna(row.peer_rank) else None,
                "peer_count": int(row.peer_count) if pd.notna(row.peer_count) else None,
                "close": _dec4(row.close),
                "acc_dis": row.acc_dis if pd.notna(row.acc_dis) else None,
                "acc_dis_ratio": _dec4(row.acc_dis_ratio) if pd.notna(row.acc_dis_ratio) else None,
            }
        )
    return out


def _pct_rank_1_99(values: pd.Series) -> pd.Series:
    out = pd.Series(pd.NA, index=values.index, dtype="object")
    scored = values.notna()
    if scored.any():
        ranks = values[scored].astype(float).rank(method="average", pct=True)
        out.loc[scored] = (ranks * 98 + 1).round().clip(1, 99).astype(int)
    return out


def _benchmark_reads(
    dates: list, prices, bench: dict[date, float] | None
) -> tuple[bool | None, bool | None, float | None]:
    """(rs_line_high, rs_line_leads, down_capture) on sessions both series have."""
    if not bench:
        return None, None, None
    stock: list[float] = []
    index: list[float] = []
    for d, p in zip(dates, prices):
        b = bench.get(d)
        if b:
            stock.append(float(p))
            index.append(b)
    at_high, leads = rs_line_state(stock, index)
    s = stock[-DOWN_CAPTURE_WINDOW - 1 :]
    b = index[-DOWN_CAPTURE_WINDOW - 1 :]
    s_ret = [(s[i] / s[i - 1] - 1.0) * 100.0 for i in range(1, len(s)) if s[i - 1] > 0 and b[i - 1] > 0]
    b_ret = [(b[i] / b[i - 1] - 1.0) * 100.0 for i in range(1, len(s)) if s[i - 1] > 0 and b[i - 1] > 0]
    return at_high, leads, down_capture(s_ret, b_ret)


def _rs_raw(prices) -> float | None:
    """Weighted blend of available 3/6/9/12-month returns (session approx).

    Uses whichever windows fit the series and renormalizes weights so ~1y
    histories still get an RS score (252-day leg omitted until enough bars).
    """
    n = len(prices)
    last = float(prices[-1])
    if last <= 0 or n < MIN_BARS_FOR_RS + 1:
        return None
    weighted = 0.0
    wsum = 0.0
    for window, weight in zip(RS_WINDOWS, RS_WEIGHTS, strict=True):
        if n <= window:
            continue
        past = float(prices[-(window + 1)])
        if past <= 0:
            continue
        weighted += weight * (last / past - 1.0)
        wsum += weight
    if wsum <= 0:
        return None
    return float(weighted / wsum)


def _atr14(highs, lows, closes, window: int = 14) -> float | None:
    """Average True Range, simple (not Wilder-smoothed) mean over `window`
    sessions -- transparent, not a clone of any proprietary variant."""
    n = len(closes)
    if n < window + 1:
        return None
    trs = []
    for i in range(n - window, n):
        h, lo, pc = highs[i], lows[i], closes[i - 1]
        trs.append(max(h - lo, abs(h - pc), abs(lo - pc)))
    return float(sum(trs) / len(trs))


def _no_demand_supply(prices, vols, window: int = 20) -> tuple[bool | None, bool | None]:
    """Today's volume vs the prior `window` days' average (today excluded).
    No-Demand: up-day on below-average volume (real demand didn't show up).
    No-Supply: down-day on below-average volume (real supply pressure absent)."""
    n = len(prices)
    if n < window + 2:
        return None, None
    avg_vol = sum(vols[n - 1 - window : n - 1]) / window
    today_vol = vols[n - 1]
    chg = prices[n - 1] - prices[n - 2]
    if avg_vol <= 0:
        return None, None
    return bool(chg > 0 and today_vol < avg_vol), bool(chg < 0 and today_vol < avg_vol)


def _pocket_pivot(prices, vols, window: int = 10) -> bool | None:
    """Kacher & Morales: today's up-day volume exceeds the highest down-day
    volume of the prior `window` sessions -- an early accumulation signal
    that fires while a stock is still inside its base, before a breakout."""
    n = len(prices)
    if n < window + 2:
        return None
    if prices[n - 1] - prices[n - 2] <= 0:
        return False
    down_vols = [vols[i] for i in range(n - 1 - window, n - 1) if prices[i] - prices[i - 1] < 0]
    if not down_vols:
        return None
    return bool(vols[n - 1] > max(down_vols))


def _buyable_gap_up(opens, closes, atr14: float | None) -> bool | None:
    """Kacher & Morales: gap >= 0.75x the 14-session ATR on the gap day, and
    the stock holds its gap (close doesn't give back more than ~2% of the
    open) -- our own simplified proxy for "holds the low", not exact."""
    n = len(closes)
    if n < 2 or atr14 is None or atr14 <= 0:
        return None
    prev_close = closes[n - 2]
    gap = opens[n - 1] - prev_close
    if gap < 0.75 * atr14:
        return False
    return bool(closes[n - 1] >= opens[n - 1] * 0.98)


def _bb_squeeze(prices, window: int = 20, lookback: int = 126) -> tuple[float | None, bool | None]:
    """Bollinger band-width % = (upper - lower) / middle * 100, 20-session
    2-std bands. Squeeze = today's width sits at/below the 10th percentile
    of its own trailing `lookback` sessions -- volatility contracted to a
    multi-month low, often preceding an expansion (direction-agnostic)."""
    n = len(prices)
    if n < window + 20:
        return None, None
    s = pd.Series(prices)
    ma = s.rolling(window).mean()
    std = s.rolling(window).std()
    width_pct = ((ma + 2 * std) - (ma - 2 * std)) / ma * 100
    width = width_pct.dropna()
    if width.empty:
        return None, None
    today_width = float(width.iloc[-1])
    trailing = width.iloc[-lookback:] if len(width) >= lookback else width
    threshold = float(trailing.quantile(0.10))
    return today_width, bool(today_width <= threshold)


def _last_ema(prices, span: int) -> float:
    s = pd.Series(prices)
    return float(s.ewm(span=span, adjust=False).mean().iloc[-1])


def _sma_rising(prices, window: int = 150, lookback: int = 20) -> bool | None:
    """Weinstein's "30-week MA turning up" Stage-2 criterion, computed
    directly off the same close series: today's `window`-session SMA is
    higher than it was `lookback` sessions ago (~1 month for lookback=20).
    A flat/declining 150-SMA with price merely poking above it is Stage 1
    (basing) or Stage 3 (topping), not a real Stage 2 advance."""
    n = len(prices)
    if n < window + lookback:
        return None
    sma_now = float(prices[-window:].mean())
    sma_then = float(prices[-window - lookback : -lookback].mean())
    return bool(sma_now > sma_then)


def _vcp_contractions(highs, lows, vols, *, pivot_window: int = 3, lookback: int = 130) -> tuple[int, float | None]:
    """Minervini-style VCP: find alternating swing highs/lows over the
    trailing `lookback` sessions (a bar is a pivot if it's the max/min of
    its own +/- `pivot_window` neighborhood), turn consecutive High->Low
    pairs into "legs" (% range + average volume during the leg), then count
    how many of the most recent legs form a tightening streak -- each leg's
    range AND average volume smaller than the leg before it. Real pattern
    detection off price/volume, not a proxy threshold. Returns
    (contractions, final_leg_pct_range)."""
    n = len(highs)
    if n < lookback:
        return 0, None
    start = n - lookback
    sub_h = highs[start:]
    sub_l = lows[start:]
    sub_v = vols[start:] if len(vols) >= n else [0] * (n - start)
    m = len(sub_h)
    if m < pivot_window * 2 + 4:
        return 0, None

    pivots: list[tuple[int, str, float]] = []
    for i in range(pivot_window, m - pivot_window):
        win_h = sub_h[i - pivot_window : i + pivot_window + 1]
        win_l = sub_l[i - pivot_window : i + pivot_window + 1]
        if sub_h[i] >= max(win_h):
            pivots.append((i, "H", sub_h[i]))
        elif sub_l[i] <= min(win_l):
            pivots.append((i, "L", sub_l[i]))

    cleaned: list[tuple[int, str, float]] = []
    for p in pivots:
        if cleaned and cleaned[-1][1] == p[1]:
            if (p[1] == "H" and p[2] > cleaned[-1][2]) or (p[1] == "L" and p[2] < cleaned[-1][2]):
                cleaned[-1] = p
            continue
        cleaned.append(p)
    if len(cleaned) < 4:
        return 0, None

    legs: list[tuple[float, float]] = []
    for a, b in zip(cleaned, cleaned[1:]):
        if a[1] == "H" and b[1] == "L" and a[2] > 0:
            leg_pct = (a[2] - b[2]) / a[2] * 100
            span = sub_v[a[0] : b[0] + 1]
            leg_vol = sum(span) / len(span) if len(span) else 0.0
            legs.append((leg_pct, leg_vol))
    if len(legs) < 2:
        return 0, None

    contractions = 1
    for i in range(len(legs) - 1, 0, -1):
        cur_pct, cur_vol = legs[i]
        prev_pct, prev_vol = legs[i - 1]
        if cur_pct < prev_pct and cur_vol < prev_vol:
            contractions += 1
        else:
            break
    return contractions, legs[-1][0]


def _stage2_transition(
    prices,
    vols,
    *,
    window: int = 10,
    avg_window: int = 20,
    vol_mult: float = 1.5,
) -> tuple[bool, int | None]:
    """O'Neil/Weinstein's Stage 1->2 breakout moment: price crosses from NOT
    fully above SMA50/150/200 to fully above all three, on a day whose
    volume is >= `vol_mult` x its own trailing `avg_window`-day average
    (the reclaim day's volume expansion is what separates a real breakout
    from a listless drift above the base). Scans the trailing `window`
    sessions for that crossing. Returns (fired, sessions_since)."""
    n = len(prices)
    if n < 200 + window + avg_window:
        return False, None
    s = pd.Series(prices)
    sma50 = s.rolling(50).mean()
    sma150 = s.rolling(150).mean()
    sma200 = s.rolling(200).mean()
    stack_above = (s > sma50) & (s > sma150) & (s > sma200)
    vol_s = pd.Series(vols[-len(s):]) if len(vols) >= len(s) else pd.Series(vols)
    avg_vol = vol_s.rolling(avg_window).mean().shift(1)

    for offset in range(0, window):
        i = n - 1 - offset
        if i < 1:
            break
        if bool(stack_above.iloc[i]) and not bool(stack_above.iloc[i - 1]):
            av = avg_vol.iloc[i]
            v = vol_s.iloc[i] if i < len(vol_s) else None
            if av and av > 0 and v is not None and v >= vol_mult * av:
                return True, offset
    return False, None


def _updown_vol_ratio(prices, vols, window: int = 50) -> float | None:
    """IBD-style: sum(volume on up-days) / sum(volume on down-days), trailing
    `window` sessions. Flat days (close == prev close) count toward neither
    side, same convention IBD itself uses."""
    n = len(prices)
    if n < window + 1:
        return None
    up_vol = 0.0
    down_vol = 0.0
    for i in range(n - window, n):
        chg = prices[i] - prices[i - 1]
        v = float(vols[i]) if i < len(vols) else 0.0
        if chg > 0:
            up_vol += v
        elif chg < 0:
            down_vol += v
    if down_vol <= 0:
        return None
    return up_vol / down_vol


def _dec4(v) -> Decimal:
    return Decimal(str(round(float(v), 4)))


def _dec2(v) -> Decimal:
    # Clamp so a pathological series can't overflow the NUMERIC(8,2) columns.
    return Decimal(str(round(max(-9999.0, min(9999.0, float(v))), 2)))


def _dec8(v) -> Decimal:
    return Decimal(str(round(float(v), 8)))
