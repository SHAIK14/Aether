from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import uuid4

from app.application.services.eod_bar_rows import bars_to_price_rows


@dataclass
class Bar:
    trading_date: date
    symbol: str
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    prev_close: Decimal | None


def _bar(*, close: str, prev_close: str) -> Bar:
    value = Decimal(close)
    return Bar(
        trading_date=date(2026, 11, 10),
        symbol="TEST",
        open=value,
        high=value,
        low=value,
        close=value,
        volume=1_000,
        prev_close=Decimal(prev_close),
    )


def test_normal_daily_change_is_retained() -> None:
    rows, unmatched = bars_to_price_rows(
        [_bar(close="120", prev_close="100")],
        {"TEST": uuid4()},
    )

    assert unmatched == 0
    assert rows[0]["change_pct"] == Decimal("20.0000")


def test_impossible_daily_change_is_not_a_momentum_signal() -> None:
    rows, unmatched = bars_to_price_rows(
        [_bar(close="250", prev_close="100")],
        {"TEST": uuid4()},
    )

    assert unmatched == 0
    assert rows[0]["change_pct"] is None
