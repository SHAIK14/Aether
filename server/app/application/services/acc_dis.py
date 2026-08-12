"""Transparent Acc/Dis proxy (not IBD proprietary).

65-session up-volume / (up+down volume) → letter A–E.
"""

from __future__ import annotations

from decimal import Decimal


ACC_DIS_SESSIONS = 65  # ~13 weeks


def acc_dis_from_series(
    closes: list[float],
    volumes: list[int],
    *,
    sessions: int = ACC_DIS_SESSIONS,
) -> tuple[str | None, Decimal | None]:
    """Return (letter, up_share) for the last `sessions` bars.

    Up day = close > prior close (uses that day's volume). Flat days ignored.
    """
    n = min(len(closes), len(volumes))
    if n < sessions + 1:
        return None, None
    c = closes[-(sessions + 1) :]
    v = volumes[-(sessions + 1) :]
    up = 0
    down = 0
    for i in range(1, len(c)):
        vol = int(v[i] or 0)
        if vol <= 0:
            continue
        if c[i] > c[i - 1]:
            up += vol
        elif c[i] < c[i - 1]:
            down += vol
    tot = up + down
    if tot <= 0:
        return None, None
    ratio = Decimal(up) / Decimal(tot)
    letter = _letter(float(ratio))
    return letter, ratio.quantize(Decimal("0.0001"))


def _letter(r: float) -> str:
    if r >= 0.62:
        return "A"
    if r >= 0.54:
        return "B"
    if r >= 0.46:
        return "C"
    if r >= 0.38:
        return "D"
    return "E"
