"""Store and read option chains (tables from migration 035)."""

from __future__ import annotations

import asyncio
import math
from datetime import date, timedelta

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.options.chain import ChainRow, parse_chain, price_of, summarize
from app.infrastructure.persistence.models import OptionChainModel, OptionDailyModel

KEEP_CHAIN_DAYS = 120
TRADING_DAYS = 252


async def store_chain(session: AsyncSession, blob: bytes, day: date) -> int:
    rows: list[ChainRow] = await asyncio.to_thread(parse_chain, blob, day)
    if not rows:
        return 0
    daily = summarize(rows)
    await session.execute(delete(OptionChainModel).where(OptionChainModel.trade_date == day))
    payload = [
        {
            "trade_date": r.trade_date,
            "symbol": r.symbol,
            "expiry": r.expiry,
            "strike": r.strike,
            "opt": r.opt,
            "close": r.close,
            "settle": r.settle,
            "oi": r.oi,
            "oi_chg": r.oi_chg,
            "volume": r.volume,
            "underlying": r.underlying,
            "lot": r.lot,
            "iv": r.iv,
            "delta": r.delta,
            "gamma": r.gamma,
        }
        for r in rows
    ]
    for i in range(0, len(payload), 2000):
        await session.execute(insert(OptionChainModel).values(payload[i : i + 2000]))
    for i in range(0, len(daily), 500):
        stmt = insert(OptionDailyModel).values(daily[i : i + 500])
        stmt = stmt.on_conflict_do_update(
            index_elements=["trade_date", "symbol"],
            set_={c: stmt.excluded[c] for c in daily[0] if c not in ("trade_date", "symbol")},
        )
        await session.execute(stmt)
    await session.execute(delete(OptionChainModel).where(OptionChainModel.trade_date < day - timedelta(days=KEEP_CHAIN_DAYS)))
    await session.commit()
    return len(rows)


def _n(v, nd: int = 2):
    if v is None:
        return None
    f = float(v)
    return None if not math.isfinite(f) else round(f, nd)


async def option_symbols(session: AsyncSession) -> dict:
    last = (await session.execute(select(OptionDailyModel.trade_date).order_by(OptionDailyModel.trade_date.desc()).limit(1))).scalar()
    if last is None:
        return {"date": None, "symbols": []}
    syms = (await session.execute(select(OptionDailyModel.symbol).where(OptionDailyModel.trade_date == last).order_by(OptionDailyModel.symbol))).scalars().all()
    return {"date": last.isoformat(), "symbols": syms}


async def chain(session: AsyncSession, symbol: str, day: date | None = None, expiry: date | None = None) -> dict | None:
    sym = symbol.upper()
    if day is None:
        day = (
            await session.execute(select(OptionChainModel.trade_date).where(OptionChainModel.symbol == sym).order_by(OptionChainModel.trade_date.desc()).limit(1))
        ).scalar()
        if day is None:
            return None
    rows = (await session.execute(select(OptionChainModel).where(OptionChainModel.symbol == sym, OptionChainModel.trade_date == day))).scalars().all()
    if not rows:
        return None
    expiries = sorted({r.expiry for r in rows})
    summary = (await session.execute(select(OptionDailyModel).where(OptionDailyModel.symbol == sym, OptionDailyModel.trade_date == day))).scalar_one_or_none()
    pick = expiry if expiry in expiries else (summary.expiry if summary and summary.expiry in expiries else expiries[0])
    spot = float(next((r.underlying for r in rows if r.underlying), 0) or 0)
    strikes: dict[float, dict] = {}
    for r in rows:
        if r.expiry != pick:
            continue
        k = float(r.strike)
        side = "call" if r.opt == "CE" else "put"
        cr = ChainRow(r.trade_date, r.symbol, r.expiry, k, r.opt, _n(r.close), _n(r.settle), r.oi, r.oi_chg, r.volume, _n(r.underlying), r.lot)
        gex = (r.gamma or 0) * r.oi * spot * spot * 0.01 * (1 if r.opt == "CE" else -1) / 1e7
        strikes.setdefault(k, {"strike": k, "gex_cr": 0.0})[side] = {
            "price": _n(price_of(cr)),
            "traded": r.volume > 0,
            "oi": r.oi,
            "oi_chg": r.oi_chg,
            "volume": r.volume,
            "iv": _n((r.iv or 0) * 100, 2) if r.iv else None,
            "delta": _n(r.delta, 3),
        }
        strikes[k]["gex_cr"] = round(strikes[k]["gex_cr"] + gex, 3)
    lot = next((r.lot for r in rows if r.lot), None)
    return {
        "symbol": sym,
        "date": day.isoformat(),
        "spot": _n(spot),
        "lot": lot,
        "expiries": [e.isoformat() for e in expiries],
        "expiry": pick.isoformat(),
        "dte": (pick - day).days,
        "summary": _daily_dict(summary) if summary else None,
        "strikes": [strikes[k] for k in sorted(strikes)],
        "note": "Prices are closing prices; strikes that did not trade use NSE's settlement price. IV and Greeks are ours (Black-Scholes, 6.5% rate).",
    }


def _daily_dict(d: OptionDailyModel) -> dict:
    return {
        "date": d.trade_date.isoformat(),
        "spot": _n(d.spot),
        "expiry": d.expiry.isoformat() if d.expiry else None,
        "dte": d.dte,
        "atm_strike": _n(d.atm_strike),
        "atm_iv": _n((d.atm_iv or 0) * 100) if d.atm_iv else None,
        "straddle": _n(d.straddle),
        "call_wall": _n(d.call_wall),
        "put_wall": _n(d.put_wall),
        "gamma_strike": _n(d.gamma_strike),
        "net_gex_cr": _n(d.net_gex_cr),
        "pcr": _n(d.pcr, 3),
        "max_pain": _n(d.max_pain),
    }


async def history(session: AsyncSession, symbol: str, days: int = 400) -> dict | None:
    sym = symbol.upper()
    rows = (
        await session.execute(
            select(OptionDailyModel)
            .where(OptionDailyModel.symbol == sym, OptionDailyModel.trade_date >= date.today() - timedelta(days=days))
            .order_by(OptionDailyModel.trade_date)
        )
    ).scalars().all()
    if not rows:
        return None
    out = [_daily_dict(r) for r in rows]
    last = rows[-1]
    ivs = [r.atm_iv for r in rows[-TRADING_DAYS:] if r.atm_iv]
    rank = pct = None
    if last.atm_iv and len(ivs) >= 20:
        lo, hi = min(ivs), max(ivs)
        rank = round((last.atm_iv - lo) / (hi - lo) * 100, 1) if hi > lo else None
        pct = round(sum(v < last.atm_iv for v in ivs) / len(ivs) * 100, 1)
    move = None
    if last.atm_iv and last.spot and last.dte is not None:
        sd = float(last.spot) * last.atm_iv * math.sqrt(max(last.dte, 0.5) / 365)
        wk = float(last.spot) * last.atm_iv * math.sqrt(7 / 365)
        move = {
            "to_expiry": _n(sd),
            "to_expiry_pct": _n(sd / float(last.spot) * 100),
            "week": _n(wk),
            "week_pct": _n(wk / float(last.spot) * 100),
            "expiry": last.expiry.isoformat() if last.expiry else None,
        }
    return {
        "symbol": sym,
        "days": len(out),
        "latest": out[-1],
        "iv_rank": rank,
        "iv_percentile": pct,
        "iv_sample": len(ivs),
        "expected_move": move,
        "history": out,
        "note": f"IV rank: where today's ATM IV sits between the past year's low (0) and high (100). Based on {len(ivs)} sessions; a full year is {TRADING_DAYS}.",
    }


async def iv_series(session: AsyncSession, symbol: str) -> list[tuple[date, float, float | None]]:
    """(date, ATM IV, spot) for the insight layer."""
    rows = (
        await session.execute(
            text("SELECT trade_date, atm_iv, spot FROM option_daily WHERE symbol = :s AND atm_iv IS NOT NULL ORDER BY trade_date"),
            {"s": symbol.upper()},
        )
    ).all()
    return [(r.trade_date, float(r.atm_iv), float(r.spot) if r.spot else None) for r in rows]
