"""Compute IBD-style RS Rating + EMA/SMA snapshots into daily_metrics."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Callable
from uuid import UUID, uuid4

import pandas as pd
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    SymbolMetaModel,
)

ProgressFn = Callable[[str], None]

# IBD-style lookbacks (trading sessions) and weights
RS_WINDOWS = (63, 126, 189, 252)
RS_WEIGHTS = (0.40, 0.20, 0.20, 0.20)
MIN_BARS_FOR_RS = 63
LOOKBACK_CALENDAR_DAYS = 420  # ~14 months calendar to cover 252 sessions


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
        upsert_chunk: int = 1_000,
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
            rows = _compute_metric_rows(closes, asof, meta)
            with_rs = sum(1 for r in rows if r.get("rs_rating") is not None)
            self._progress(f"upserting {len(rows):,} metric rows ({with_rs} with RS) …")

            upserted = 0
            for i in range(0, len(rows), self._chunk):
                chunk = rows[i : i + self._chunk]
                await self._upsert(chunk)
                await self._session.commit()
                upserted += len(chunk)
                if (i // self._chunk) % 10 == 0:
                    self._progress(f"  upserted {upserted:,}/{len(rows):,}")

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
        adj_close = (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close")
        stmt = (
            select(
                DailyPriceModel.symbol_id,
                DailyPriceModel.trading_date,
                adj_close,
                DailyPriceModel.volume,
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= asof)
            .order_by(DailyPriceModel.symbol_id, DailyPriceModel.trading_date)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        if not rows:
            return pd.DataFrame(columns=["symbol_id", "trading_date", "close", "volume"])
        df = pd.DataFrame(rows, columns=["symbol_id", "trading_date", "close", "volume"])
        df["close"] = df["close"].astype(float)
        df["volume"] = df["volume"].fillna(0).astype(int)
        return df

    async def _load_industry_map(self) -> dict[UUID, str | None]:
        stmt = select(SymbolMetaModel.symbol_id, SymbolMetaModel.industry)
        result = await self._session.execute(stmt)
        return {row.symbol_id: row.industry for row in result.all()}

    async def _upsert(self, rows: list[dict]) -> None:
        if not rows:
            return
        stmt = insert(DailyMetricsModel).values(rows)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_daily_metrics_asof_symbol",
            set_={
                "rs_rating": stmt.excluded.rs_rating,
                "rs_raw": stmt.excluded.rs_raw,
                "ema_20": stmt.excluded.ema_20,
                "ema_50": stmt.excluded.ema_50,
                "sma_50": stmt.excluded.sma_50,
                "sma_200": stmt.excluded.sma_200,
                "peer_rank": stmt.excluded.peer_rank,
                "peer_count": stmt.excluded.peer_count,
                "close": stmt.excluded.close,
                "acc_dis": stmt.excluded.acc_dis,
                "acc_dis_ratio": stmt.excluded.acc_dis_ratio,
            },
        )
        await self._session.execute(stmt)


def _compute_metric_rows(
    closes: pd.DataFrame,
    asof: date,
    industry_map: dict[UUID, str | None],
) -> list[dict]:
    from app.application.services.acc_dis import acc_dis_from_series

    records: list[dict] = []
    for symbol_id, g in closes.groupby("symbol_id", sort=False):
        g = g.sort_values("trading_date")
        if g.empty or g["trading_date"].iloc[-1] != asof:
            # require a bar on asof date
            continue
        prices = g["close"].to_numpy(dtype=float)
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
        sma_200 = float(prices[-200:].mean()) if n >= 200 else None

        rs_raw = _rs_raw(prices) if n >= MIN_BARS_FOR_RS else None
        letter, ratio = acc_dis_from_series(list(prices), vols)

        records.append(
            {
                "symbol_id": symbol_id,
                "close": close,
                "ema_20": ema_20,
                "ema_50": ema_50,
                "sma_50": sma_50,
                "sma_200": sma_200,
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
                "sma_200": _dec4(row.sma_200) if pd.notna(row.sma_200) else None,
                "peer_rank": int(row.peer_rank) if pd.notna(row.peer_rank) else None,
                "peer_count": int(row.peer_count) if pd.notna(row.peer_count) else None,
                "close": _dec4(row.close),
                "acc_dis": row.acc_dis if pd.notna(row.acc_dis) else None,
                "acc_dis_ratio": _dec4(row.acc_dis_ratio) if pd.notna(row.acc_dis_ratio) else None,
            }
        )
    return out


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


def _last_ema(prices, span: int) -> float:
    s = pd.Series(prices)
    return float(s.ewm(span=span, adjust=False).mean().iloc[-1])


def _dec4(v) -> Decimal:
    return Decimal(str(round(float(v), 4)))


def _dec8(v) -> Decimal:
    return Decimal(str(round(float(v), 8)))
