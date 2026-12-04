"""Option chain from one F&O bhavcopy: per-strike rows for the two nearest expiries,
IV and Greeks, and a one-line daily summary per underlying.

Prices: the close when the strike traded that day, otherwise NSE's settlement price
(a theoretical price for untraded strikes). IV from untraded strikes is marked by
volume = 0 so screens can grey it out."""

from __future__ import annotations

import csv
import io
import zipfile
from dataclasses import dataclass
from datetime import date

import numpy as np

from app.application.services.options.greeks import greeks, implied_vol, years

KEEP_EXPIRIES = 2
INDEX_KEEP_EXPIRIES = 3  # weekly index options: also keep the monthly in view
MIN_DTE_FOR_ATM = 5  # near expiry IV is noisy: use the next expiry for ATM IV


@dataclass(slots=True)
class ChainRow:
    trade_date: date
    symbol: str
    expiry: date
    strike: float
    opt: str
    close: float | None
    settle: float | None
    oi: int
    oi_chg: int
    volume: int
    underlying: float | None
    lot: int | None
    iv: float | None = None
    delta: float | None = None
    gamma: float | None = None


def _f(x: str | None) -> float | None:
    try:
        v = float((x or "").replace(",", ""))
    except ValueError:
        return None
    return v


def _i(x: str | None) -> int:
    v = _f(x)
    return int(v) if v is not None else 0


def parse_chain(blob: bytes, day: date) -> list[ChainRow]:
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        name = next((n for n in zf.namelist() if n.endswith(".csv")), None)
        if not name:
            return []
        with zf.open(name) as raw:
            rows: list[ChainRow] = []
            for r in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8", errors="replace")):
                tp = (r.get("FinInstrmTp") or "").strip().upper()
                if tp not in ("STO", "IDO"):
                    continue
                opt = (r.get("OptnTp") or "").strip().upper()
                xp = (r.get("XpryDt") or "").strip()
                strike = _f(r.get("StrkPric"))
                if opt not in ("CE", "PE") or not xp or strike is None:
                    continue
                try:
                    expiry = date.fromisoformat(xp)
                except ValueError:
                    continue
                rows.append(
                    ChainRow(
                        trade_date=day,
                        symbol=(r.get("TckrSymb") or "").strip().upper(),
                        expiry=expiry,
                        strike=strike,
                        opt=opt,
                        close=_f(r.get("ClsPric")),
                        settle=_f(r.get("SttlmPric")),
                        oi=_i(r.get("OpnIntrst")),
                        oi_chg=_i(r.get("ChngInOpnIntrst")),
                        volume=_i(r.get("TtlTradgVol")),
                        underlying=_f(r.get("UndrlygPric")),
                        lot=_i(r.get("NewBrdLotQty")) or None,
                    )
                )
    # Keep the nearest expiries per underlying.
    index_syms = {r.symbol for r in rows if r.symbol in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50")}
    exp_by: dict[str, list[date]] = {}
    for r in rows:
        exp_by.setdefault(r.symbol, []).append(r.expiry)
    keep = {s: set(sorted(set(e))[: INDEX_KEEP_EXPIRIES if s in index_syms else KEEP_EXPIRIES]) for s, e in exp_by.items()}
    rows = [r for r in rows if r.expiry in keep[r.symbol] and r.expiry >= day]
    add_greeks(rows)
    return rows


def price_of(r: ChainRow) -> float | None:
    if r.volume > 0 and r.close:
        return r.close
    return r.settle or r.close


def add_greeks(rows: list[ChainRow]) -> None:
    if not rows:
        return
    px = np.array([price_of(r) or np.nan for r in rows])
    spot = np.array([r.underlying or np.nan for r in rows])
    k = np.array([r.strike for r in rows])
    t = years(np.array([(r.expiry - r.trade_date).days for r in rows]))
    call = np.array([r.opt == "CE" for r in rows])
    iv = implied_vol(px, spot, k, t, call)
    delta, gamma = greeks(spot, k, t, np.where(np.isnan(iv), 0.3, iv), call)
    for r, a, d, g in zip(rows, iv, delta, gamma):
        if a == a:
            r.iv = round(float(a), 5)
            r.delta = round(float(d), 4)
            r.gamma = float(g)


def summarize(rows: list[ChainRow]) -> list[dict]:
    """One row per underlying: ATM IV and straddle (nearest expiry with ≥ 5 days left),
    call/put walls (largest OI), put/call ratio and max pain on that same expiry, the strike with the most gamma, net
    gamma exposure (₹ Cr per 1% move; >0 dealers damp moves, <0 they add to them),
    over the kept expiries."""
    by: dict[str, list[ChainRow]] = {}
    for r in rows:
        by.setdefault(r.symbol, []).append(r)
    out = []
    for sym, rs in by.items():
        spot = next((r.underlying for r in rs if r.underlying), None)
        if not spot:
            continue
        expiries = sorted({r.expiry for r in rs})
        day = rs[0].trade_date
        pick = next((e for e in expiries if (e - day).days >= MIN_DTE_FOR_ATM), expiries[-1])
        on = [r for r in rs if r.expiry == pick]
        strikes = sorted({r.strike for r in on})
        atm = min(strikes, key=lambda s: abs(s - spot)) if strikes else None
        ce = next((r for r in on if r.strike == atm and r.opt == "CE"), None)
        pe = next((r for r in on if r.strike == atm and r.opt == "PE"), None)
        ivs = [x.iv for x in (ce, pe) if x is not None and x.iv]
        atm_iv = sum(ivs) / len(ivs) if ivs else None
        straddle = (price_of(ce) or 0) + (price_of(pe) or 0) if ce and pe else None
        n_rows = on
        call_oi: dict[float, int] = {}
        put_oi: dict[float, int] = {}
        for r in n_rows:
            (call_oi if r.opt == "CE" else put_oi)[r.strike] = (call_oi if r.opt == "CE" else put_oi).get(r.strike, 0) + r.oi
        call_wall = max(call_oi, key=call_oi.get) if call_oi and max(call_oi.values()) > 0 else None
        put_wall = max(put_oi, key=put_oi.get) if put_oi and max(put_oi.values()) > 0 else None
        gex: dict[float, float] = {}
        for r in rs:
            if r.gamma is None or not r.oi:
                continue
            g = r.gamma * r.oi * spot * spot * 0.01 * (1 if r.opt == "CE" else -1)
            gex[r.strike] = gex.get(r.strike, 0.0) + g
        gamma_strike = max(gex, key=lambda s: abs(gex[s])) if gex else None
        tot_call = sum(call_oi.values())
        tot_put = sum(put_oi.values())
        out.append(
            {
                "trade_date": day,
                "symbol": sym,
                "spot": spot,
                "expiry": pick,
                "dte": (pick - day).days,
                "atm_strike": atm,
                "atm_iv": round(atm_iv, 5) if atm_iv else None,
                "straddle": round(straddle, 2) if straddle else None,
                "call_wall": call_wall,
                "put_wall": put_wall,
                "gamma_strike": gamma_strike,
                "net_gex_cr": round(sum(gex.values()) / 1e7, 3) if gex else None,
                "pcr": round(tot_put / tot_call, 3) if tot_call else None,
                "max_pain": _max_pain(call_oi, put_oi),
            }
        )
    return out


def _max_pain(call_oi: dict[float, int], put_oi: dict[float, int]) -> float | None:
    strikes = sorted(set(call_oi) | set(put_oi))
    if not strikes:
        return None
    best, pain_best = None, None
    for s in strikes:
        pain = sum(oi * (s - k) for k, oi in call_oi.items() if k < s) + sum(oi * (k - s) for k, oi in put_oi.items() if k > s)
        if pain_best is None or pain < pain_best:
            best, pain_best = s, pain
    return best
