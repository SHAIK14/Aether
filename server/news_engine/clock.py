"""Market time in India. A Clock is a plug so tests can replay any past day."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
OPEN = time(9, 15)
CLOSE = time(15, 30)


def ist(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST)


def filing_window(dt: datetime) -> str:
    """market | pre_market | after_market | weekend (IST)."""
    t = ist(dt)
    if t.weekday() >= 5:
        return "weekend"
    if t.time() < OPEN:
        return "pre_market"
    if t.time() <= CLOSE:
        return "market"
    return "after_market"


class SystemClock:
    """Real time, weekdays as sessions, minus a holiday set the host can give."""

    def __init__(self, holidays: set[date] | None = None) -> None:
        self.holidays = holidays or set()

    def now(self) -> datetime:
        return datetime.now(IST)

    def is_session(self, d: date) -> bool:
        return d.weekday() < 5 and d not in self.holidays

    def market_hours(self, at: datetime | None = None) -> bool:
        t = ist(at or self.now())
        return self.is_session(t.date()) and time(9, 0) <= t.time() <= time(16, 0)


class FixedClock(SystemClock):
    """A clock stuck at one moment (replays and tests)."""

    def __init__(self, at: datetime, holidays: set[date] | None = None) -> None:
        super().__init__(holidays)
        self.at = at

    def now(self) -> datetime:
        return ist(self.at)
