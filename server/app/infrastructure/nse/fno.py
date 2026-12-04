"""NSE F&O UDiFF bhavcopy → per-underlying open interest."""

from __future__ import annotations

import csv
import io
import logging
import zipfile
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

URL = "https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_{yyyymmdd}_F_0000.csv.zip"
WARM = ("https://www.nseindia.com", "https://www.nseindia.com/all-reports-derivatives")


@dataclass(frozen=True, slots=True)
class FnoOiRow:
    trade_date: date
    symbol: str
    futures_oi: int
    options_oi: int
    futures_oi_chg: int
    options_oi_chg: int
    call_oi: int
    put_oi: int
    rollover_pct: Decimal | None = None
    max_pain_strike: Decimal | None = None
    max_pain_expiry: date | None = None

    @property
    def total_oi(self) -> int:
        return self.futures_oi + self.options_oi

    @property
    def pcr(self) -> Decimal | None:
        """Put/Call OI ratio. <0.7 call-heavy, 0.7-1.0 neutral, >1.3 put-heavy (contrarian read)."""
        if not self.call_oi:
            return None
        return (Decimal(self.put_oi) / Decimal(self.call_oi)).quantize(Decimal("0.0001"))


def _rollover_pct(fut_oi_by_expiry: dict[date, int]) -> Decimal | None:
    """% of combined near+next-month futures OI already sitting in the next
    month's contract -- the standard rollover-tracking formula (NSE's own
    rollover reports and every broker desk use this), computed daily rather
    than only on expiry day so it can be watched building up over the month."""
    expiries = sorted(fut_oi_by_expiry)
    if len(expiries) < 2:
        return None
    near_oi = fut_oi_by_expiry[expiries[0]]
    next_oi = fut_oi_by_expiry[expiries[1]]
    denom = near_oi + next_oi
    if denom <= 0:
        return None
    return (Decimal(next_oi) / Decimal(denom) * 100).quantize(Decimal("0.01"))


def _max_pain(opt_oi_by_expiry: dict[date, dict[tuple[Decimal, str], int]]) -> tuple[date, Decimal] | None:
    """Max pain: the strike at which option writers' aggregate payout
    obligation (intrinsic value owed to holders at expiry) is smallest.
    Uses the nearest listed options expiry only. Candidates are the actual
    listed strikes -- the payout function is piecewise-linear so the minimum
    always falls on a strike, evaluating only interior points is standard
    practice and avoids guessing a price grid."""
    if not opt_oi_by_expiry:
        return None
    nearest_expiry = min(opt_oi_by_expiry)
    strikes_oi = opt_oi_by_expiry[nearest_expiry]
    strikes = sorted({k for k, _ in strikes_oi})
    if not strikes:
        return None
    call_oi = {k: strikes_oi.get((k, "CE"), 0) for k in strikes}
    put_oi = {k: strikes_oi.get((k, "PE"), 0) for k in strikes}

    best_strike = None
    best_pain = None
    for s in strikes:
        pain = Decimal(0)
        for k in strikes:
            if k < s:
                pain += Decimal(call_oi[k]) * (s - k)
            elif k > s:
                pain += Decimal(put_oi[k]) * (k - s)
        if best_pain is None or pain < best_pain:
            best_pain = pain
            best_strike = s
    if best_strike is None:
        return None
    return nearest_expiry, best_strike


class NseFnoError(RuntimeError):
    pass


class NseFnoClient:
    def __init__(self, *, timeout: float = 60.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "*/*",
            "Referer": "https://www.nseindia.com/all-reports-derivatives",
        }

    def fetch_day(self, trading_date: date) -> list[FnoOiRow] | None:
        blob = self.fetch_zip(trading_date)
        return None if blob is None else _parse_zip(blob, trading_date)

    def fetch_zip(self, trading_date: date) -> bytes | None:
        """The raw UDiFF zip (also parsed for option chains, see services/options)."""
        if trading_date.weekday() >= 5:
            return None
        url = URL.format(yyyymmdd=trading_date.strftime("%Y%m%d"))
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as c:
            for w in WARM:
                try:
                    c.get(w)
                except httpx.HTTPError:
                    pass
            resp = c.get(url)
            if resp.status_code == 404:
                return None
            if resp.status_code != 200:
                raise NseFnoError(f"F&O HTTP {resp.status_code} for {trading_date}")
            return resp.content


def _parse_zip(blob: bytes, expected: date) -> list[FnoOiRow]:
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        name = next((n for n in zf.namelist() if n.endswith(".csv")), None)
        if not name:
            return []
        with zf.open(name) as raw:
            text = io.TextIOWrapper(raw, encoding="utf-8", errors="replace")
            reader = csv.DictReader(text)
            agg: dict[str, list[int]] = {}
            fut_expiry: dict[str, dict[date, int]] = {}
            opt_expiry: dict[str, dict[date, dict[tuple[Decimal, str], int]]] = {}
            for row in reader:
                sym = (row.get("TckrSymb") or "").strip().upper()
                tp = (row.get("FinInstrmTp") or "").strip().upper()
                if not sym or tp not in {"STF", "STO"}:
                    continue
                oi = _int(row.get("OpnIntrst"))
                chg = _int(row.get("ChngInOpnIntrst"))
                xpry = _date(row.get("XpryDt"))
                # fut, opt, fut_chg, opt_chg, call, put
                slot = agg.setdefault(sym, [0, 0, 0, 0, 0, 0])
                if tp == "STF":
                    slot[0] += oi
                    slot[2] += chg
                    if xpry is not None:
                        by_expiry = fut_expiry.setdefault(sym, {})
                        by_expiry[xpry] = by_expiry.get(xpry, 0) + oi
                else:
                    slot[1] += oi
                    slot[3] += chg
                    optn_tp = (row.get("OptnTp") or "").strip().upper()
                    if optn_tp == "CE":
                        slot[4] += oi
                    elif optn_tp == "PE":
                        slot[5] += oi
                    strike = _decimal(row.get("StrkPric"))
                    if xpry is not None and strike is not None and optn_tp in ("CE", "PE"):
                        by_expiry = opt_expiry.setdefault(sym, {})
                        by_strike = by_expiry.setdefault(xpry, {})
                        key = (strike, optn_tp)
                        by_strike[key] = by_strike.get(key, 0) + oi

    out: list[FnoOiRow] = []
    for sym, v in sorted(agg.items()):
        rollover = _rollover_pct(fut_expiry.get(sym, {}))
        pain = _max_pain(opt_expiry.get(sym, {}))
        out.append(
            FnoOiRow(
                trade_date=expected,
                symbol=sym,
                futures_oi=v[0],
                options_oi=v[1],
                futures_oi_chg=v[2],
                options_oi_chg=v[3],
                call_oi=v[4],
                put_oi=v[5],
                rollover_pct=rollover,
                max_pain_expiry=pain[0] if pain else None,
                max_pain_strike=pain[1] if pain else None,
            )
        )
    return out


def _int(raw: str | None) -> int:
    if raw is None or raw.strip() == "":
        return 0
    try:
        return int(Decimal(raw.replace(",", "")))
    except (InvalidOperation, ValueError):
        return 0


def _decimal(raw: str | None) -> Decimal | None:
    if raw is None or raw.strip() == "":
        return None
    try:
        return Decimal(raw.replace(",", ""))
    except InvalidOperation:
        return None


def _date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError:
        return None
