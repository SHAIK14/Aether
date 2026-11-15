"""Yahoo income / balance / cashflow → period primitives (₹ Cr, EPS raw)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from app.infrastructure.yahoo import _num, inr_to_cr, nse_yahoo_ticker

_SALES = ("Total Revenue", "Operating Revenue")
_OP = ("Operating Income",)
_EBIT = ("EBIT",)
_EBITDA = ("EBITDA",)
_PAT = ("Net Income Common Stockholders", "Net Income")
_EPS_B = ("Basic EPS",)
_EPS_D = ("Diluted EPS",)
_EQUITY = ("Stockholders Equity", "Common Stock Equity")
_DEBT = ("Total Debt",)
_ASSETS = ("Total Assets",)
_CASH = ("Cash And Cash Equivalents",)
_CFO = (
    "Operating Cash Flow",
    "Cash Flow From Continuing Operating Activities",
)
_CAPEX = ("Capital Expenditure",)
_RECEIVABLES = ("Accounts Receivable", "Receivables")
_INTEREST_INCOME = ("Interest Income", "Interest Income Non Operating")
_ST_INVESTMENTS = ("Other Short Term Investments",)


@dataclass(frozen=True, slots=True)
class StatementPeriod:
    period_end: date
    period_type: str  # Q | Y
    fiscal_quarter: str | None
    sales_cr: Decimal | None
    operating_profit_cr: Decimal | None
    ebit_cr: Decimal | None
    ebitda_cr: Decimal | None
    pat_cr: Decimal | None
    eps_basic: Decimal | None
    eps_diluted: Decimal | None
    equity_cr: Decimal | None
    total_debt_cr: Decimal | None
    total_assets_cr: Decimal | None
    cash_cr: Decimal | None
    cfo_cr: Decimal | None
    capex_cr: Decimal | None
    receivables_cr: Decimal | None = None
    interest_income_cr: Decimal | None = None
    st_investments_cr: Decimal | None = None


@dataclass(frozen=True, slots=True)
class YahooStatements:
    symbol: str
    yahoo_ticker: str
    ok: bool
    periods: tuple[StatementPeriod, ...] = ()
    error: str | None = None


def india_fiscal_quarter(period_end: date) -> str | None:
    """India FY: Apr–Jun Q1 … Jan–Mar Q4. None if month is not a quarter-end."""
    return {3: "Q4", 6: "Q1", 9: "Q2", 12: "Q3"}.get(period_end.month)


_USD_INR: Decimal | None = None


def _usd_inr() -> Decimal:
    """Spot USDINR for the process (Yahoo INR=X)."""
    global _USD_INR
    if _USD_INR is not None:
        return _USD_INR
    import yfinance as yf

    t = yf.Ticker("INR=X")
    px = None
    try:
        px = getattr(t.fast_info, "last_price", None)
    except Exception:  # noqa: BLE001
        px = None
    if px is None:
        px = (t.info or {}).get("regularMarketPrice")
    rate = _num(px, max_abs=Decimal("200"), quant="0.0001")
    if rate is None or rate <= 0:
        raise RuntimeError("could not fetch USDINR")
    _USD_INR = rate
    return rate


def _to_cr(raw: Any, *, ccy: str, usd_inr: Decimal | None) -> Decimal | None:
    if (ccy or "INR").upper() == "USD":
        n = _num(raw, max_abs=Decimal("1e20"), quant="0.01")
        if n is None or usd_inr is None:
            return None
        return inr_to_cr(n * usd_inr)
    return inr_to_cr(raw)


def _to_eps(raw: Any, *, ccy: str, usd_inr: Decimal | None) -> Decimal | None:
    n = _num(raw)
    if n is None:
        return None
    if (ccy or "INR").upper() == "USD":
        if usd_inr is None:
            return None
        return (n * usd_inr).quantize(Decimal("0.0001"))
    return n


def _pick(
    df: Any,
    names: tuple[str, ...],
    col: Any,
    *,
    money: bool,
    ccy: str,
    usd_inr: Decimal | None,
) -> Decimal | None:
    if df is None or getattr(df, "empty", True):
        return None
    if col not in df.columns:
        return None
    for name in names:
        if name not in df.index:
            continue
        raw = df.loc[name, col]
        if money:
            return _to_cr(raw, ccy=ccy, usd_inr=usd_inr)
        return _to_eps(raw, ccy=ccy, usd_inr=usd_inr)
    return None


def _col_date(col: Any) -> date | None:
    if hasattr(col, "date"):
        try:
            return col.date()
        except Exception:  # noqa: BLE001
            pass
    if isinstance(col, datetime):
        return col.date()
    if isinstance(col, date):
        return col
    try:
        return datetime.fromisoformat(str(col)[:10]).date()
    except ValueError:
        return None


def _periods_from(
    income: Any,
    balance: Any,
    cash: Any,
    period_type: str,
    *,
    ccy: str,
    usd_inr: Decimal | None,
) -> list[StatementPeriod]:
    if income is None or getattr(income, "empty", True):
        return []
    out: list[StatementPeriod] = []
    kw = {"ccy": ccy, "usd_inr": usd_inr}
    for col in income.columns:
        end = _col_date(col)
        if end is None:
            continue
        sales = _pick(income, _SALES, col, money=True, **kw)
        pat = _pick(income, _PAT, col, money=True, **kw)
        eps_b = _pick(income, _EPS_B, col, money=False, **kw)
        eps_d = _pick(income, _EPS_D, col, money=False, **kw)
        if sales is None and pat is None and eps_b is None and eps_d is None:
            continue
        out.append(
            StatementPeriod(
                period_end=end,
                period_type=period_type,
                fiscal_quarter=india_fiscal_quarter(end) if period_type == "Q" else None,
                sales_cr=sales,
                operating_profit_cr=_pick(income, _OP, col, money=True, **kw),
                ebit_cr=_pick(income, _EBIT, col, money=True, **kw),
                ebitda_cr=_pick(income, _EBITDA, col, money=True, **kw),
                pat_cr=pat,
                eps_basic=eps_b,
                eps_diluted=eps_d,
                equity_cr=_pick(balance, _EQUITY, col, money=True, **kw),
                total_debt_cr=_pick(balance, _DEBT, col, money=True, **kw),
                total_assets_cr=_pick(balance, _ASSETS, col, money=True, **kw),
                cash_cr=_pick(balance, _CASH, col, money=True, **kw),
                cfo_cr=_pick(cash, _CFO, col, money=True, **kw),
                capex_cr=_pick(cash, _CAPEX, col, money=True, **kw),
                receivables_cr=_pick(balance, _RECEIVABLES, col, money=True, **kw),
                interest_income_cr=_pick(income, _INTEREST_INCOME, col, money=True, **kw),
                st_investments_cr=_pick(balance, _ST_INVESTMENTS, col, money=True, **kw),
            )
        )
    return out


def fetch_statements(symbol: str) -> YahooStatements:
    """Sync fetch via yfinance (call from a worker thread)."""
    import yfinance as yf

    ticker = nse_yahoo_ticker(symbol)
    try:
        t = yf.Ticker(ticker)
        q_inc = t.quarterly_income_stmt
        q_bs = t.quarterly_balance_sheet
        q_cf = t.quarterly_cashflow
        y_inc = t.income_stmt
        y_bs = t.balance_sheet
        y_cf = t.cashflow
        ccy = str((t.info or {}).get("financialCurrency") or "INR").upper()
        fx = _usd_inr() if ccy == "USD" else None
        periods = _periods_from(q_inc, q_bs, q_cf, "Q", ccy=ccy, usd_inr=fx) + _periods_from(
            y_inc, y_bs, y_cf, "Y", ccy=ccy, usd_inr=fx
        )
    except Exception as exc:  # noqa: BLE001 — batch job must continue
        return YahooStatements(symbol=symbol, yahoo_ticker=ticker, ok=False, error=str(exc)[:200])
    if not periods:
        return YahooStatements(
            symbol=symbol,
            yahoo_ticker=ticker,
            ok=False,
            error="no statement periods",
        )
    return YahooStatements(symbol=symbol, yahoo_ticker=ticker, ok=True, periods=tuple(periods))
