"""Yahoo Finance helpers for NSE equities (`{SYMBOL}.NS`).

Market cap and fundamentals enrichment only — not a price warehouse.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

# Fits NUMERIC(14, 4) — abs < 10^10
_MAX_RATIO = Decimal("9999999999.9999")
# Fits NUMERIC(18, 2) — abs < 10^16
_MAX_CR = Decimal("9999999999999999.99")
# Fits NUMERIC(10, 4)
_MAX_SMALL = Decimal("999999.9999")


def nse_yahoo_ticker(symbol: str) -> str:
    """Map NSE trading symbol to Yahoo ticker."""
    return f"{symbol.strip().upper()}.NS"


def _num(v: Any, *, max_abs: Decimal = _MAX_RATIO, quant: str = "0.0001") -> Decimal | None:
    """Parse finite number; drop NaN/Inf/overflow for Postgres NUMERIC."""
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    try:
        d = Decimal(str(f))
    except (InvalidOperation, ValueError):
        return None
    if d.copy_abs() > max_abs:
        return None
    return d.quantize(Decimal(quant))


def _int(v: Any) -> int | None:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    try:
        return int(f)
    except (TypeError, ValueError, OverflowError):
        return None


def inr_to_cr(v: Any) -> Decimal | None:
    """Yahoo money fields are INR rupees → ₹ Cr."""
    n = _num(v, max_abs=Decimal("1e20"), quant="0.01")  # raw INR before /1e7
    if n is None:
        return None
    cr = (n / Decimal("10000000")).quantize(Decimal("0.01"))
    if cr.copy_abs() > _MAX_CR:
        return None
    return cr


@dataclass(frozen=True, slots=True)
class YahooFundamentals:
    symbol: str
    yahoo_ticker: str
    ok: bool
    market_cap_cr: Decimal | None = None
    shares_outstanding: int | None = None
    float_shares: int | None = None
    enterprise_value_cr: Decimal | None = None
    trailing_pe: Decimal | None = None
    forward_pe: Decimal | None = None
    price_to_book: Decimal | None = None
    dividend_yield: Decimal | None = None
    beta: Decimal | None = None
    yahoo_sector: str | None = None
    yahoo_industry: str | None = None
    held_insiders_pct: Decimal | None = None
    held_institutions_pct: Decimal | None = None
    error: str | None = None


def fetch_fundamentals(symbol: str) -> YahooFundamentals:
    """Sync fetch via yfinance (call from a worker thread)."""
    import yfinance as yf

    ticker = nse_yahoo_ticker(symbol)
    try:
        t = yf.Ticker(ticker)
        info = t.info or {}
    except Exception as exc:  # noqa: BLE001 — batch job must continue
        return YahooFundamentals(symbol=symbol, yahoo_ticker=ticker, ok=False, error=str(exc)[:200])

    mcap = inr_to_cr(info.get("marketCap"))
    if mcap is None:
        try:
            mcap = inr_to_cr(getattr(t.fast_info, "market_cap", None))
        except Exception:  # noqa: BLE001
            mcap = None

    shares = _int(info.get("sharesOutstanding"))
    if shares is None:
        try:
            shares = _int(getattr(t.fast_info, "shares", None))
        except Exception:  # noqa: BLE001
            shares = None

    if mcap is None and shares is None:
        return YahooFundamentals(
            symbol=symbol,
            yahoo_ticker=ticker,
            ok=False,
            error="no marketCap/shares",
        )

    return YahooFundamentals(
        symbol=symbol,
        yahoo_ticker=ticker,
        ok=True,
        market_cap_cr=mcap,
        shares_outstanding=shares,
        float_shares=_int(info.get("floatShares")),
        enterprise_value_cr=inr_to_cr(info.get("enterpriseValue")),
        trailing_pe=_num(info.get("trailingPE")),
        forward_pe=_num(info.get("forwardPE")),
        price_to_book=_num(info.get("priceToBook")),
        dividend_yield=_num(info.get("dividendYield"), max_abs=_MAX_SMALL),
        beta=_num(info.get("beta"), max_abs=_MAX_SMALL),
        yahoo_sector=(str(info["sector"])[:128] if info.get("sector") else None),
        yahoo_industry=(str(info["industry"])[:128] if info.get("industry") else None),
        held_insiders_pct=_pct_field(info.get("heldPercentInsiders")),
        held_institutions_pct=_pct_field(info.get("heldPercentInstitutions")),
    )


def _pct_field(v: Any) -> Decimal | None:
    """Yahoo often returns 0.42 for 42%."""
    n = _num(v, max_abs=_MAX_SMALL)
    if n is None:
        return None
    if n <= 1:
        n = (n * Decimal("100")).quantize(Decimal("0.0001"))
    return n
