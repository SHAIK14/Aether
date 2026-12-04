"""Black-Scholes implied volatility and Greeks, vectorised (numpy).

European pricing on Indian options (stock options are European since 2011). Risk-free
rate 6.5% (about the 91-day T-bill), no dividend yield. Time to expiry in calendar days
/ 365 from the close, with half a day as the floor on expiry day."""

from __future__ import annotations

import math

import numpy as np

RATE = 0.065
_SQRT2 = math.sqrt(2.0)


def _erf(x: np.ndarray) -> np.ndarray:
    # Abramowitz & Stegun 7.1.26 (max error 1.5e-7): plenty for IV, and vectorised.
    s = np.sign(x)
    a = np.abs(x)
    t = 1.0 / (1.0 + 0.3275911 * a)
    y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * np.exp(-a * a)
    return s * y


def _ncdf(x: np.ndarray) -> np.ndarray:
    return 0.5 * (1.0 + _erf(np.asarray(x, dtype=float) / _SQRT2))


def _npdf(x: np.ndarray) -> np.ndarray:
    return np.exp(-0.5 * x * x) / math.sqrt(2 * math.pi)


def years(dte_days: np.ndarray) -> np.ndarray:
    return np.maximum(np.asarray(dte_days, dtype=float), 0.5) / 365.0


def bs_price(spot, strike, t, vol, is_call, r: float = RATE) -> np.ndarray:
    spot, strike, t, vol = (np.asarray(a, dtype=float) for a in (spot, strike, t, vol))
    sq = vol * np.sqrt(t)
    with np.errstate(all="ignore"):
        d1 = (np.log(spot / strike) + (r + 0.5 * vol * vol) * t) / sq
    d2 = d1 - sq
    disc = strike * np.exp(-r * t)
    call = spot * _ncdf(d1) - disc * _ncdf(d2)
    put = disc * _ncdf(-d2) - spot * _ncdf(-d1)
    return np.where(is_call, call, put)


def implied_vol(price, spot, strike, t, is_call, r: float = RATE, iters: int = 60) -> np.ndarray:
    """Bisection between 1% and 500%. NaN when the price is at or under intrinsic value
    (no volatility explains it) or the price is missing."""
    price, spot, strike, t = (np.asarray(a, dtype=float) for a in (price, spot, strike, t))
    is_call = np.asarray(is_call, dtype=bool)
    disc = strike * np.exp(-r * t)
    intrinsic = np.where(is_call, np.maximum(spot - disc, 0), np.maximum(disc - spot, 0))
    ok = (price > intrinsic + 1e-9) & (price > 0) & (spot > 0) & (strike > 0) & np.isfinite(price)
    lo = np.full(price.shape, 0.01)
    hi = np.full(price.shape, 5.0)
    ok &= bs_price(spot, strike, t, hi, is_call, r) > price
    for _ in range(iters):
        mid = (lo + hi) / 2
        above = bs_price(spot, strike, t, mid, is_call, r) > price
        hi = np.where(above, mid, hi)
        lo = np.where(above, lo, mid)
    return np.where(ok, (lo + hi) / 2, np.nan)


def greeks(spot, strike, t, vol, is_call, r: float = RATE) -> tuple[np.ndarray, np.ndarray]:
    """(delta, gamma). Gamma is per ₹1 move of the underlying."""
    spot, strike, t, vol = (np.asarray(a, dtype=float) for a in (spot, strike, t, vol))
    sq = vol * np.sqrt(t)
    with np.errstate(all="ignore"):
        d1 = (np.log(spot / strike) + (r + 0.5 * vol * vol) * t) / sq
        gamma = _npdf(d1) / (spot * sq)
    delta = np.where(is_call, _ncdf(d1), _ncdf(d1) - 1)
    return delta, gamma
