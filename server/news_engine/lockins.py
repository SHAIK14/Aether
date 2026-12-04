"""IPO lock-in expiry dates from SEBI's ICDR rules. Pure functions.

The dates are computed from the issue's close and listing dates, so they are "about"
dates (± a day): the exact allotment date is in the basis-of-allotment notice. Shown
labelled as computed, never as filed.

Rules used (main board):
- Anchor investors: 50% free 30 days after allotment, the rest after 90 days
  (since April 2022; before that, all anchor shares after 30 days).
- Pre-IPO shareholders (not promoters), and promoters' holding above the minimum:
  6 months after allotment (since 13 Aug 2021; 1 year before).
- Promoters' minimum contribution (20%): 18 months (since 13 Aug 2021; 3 years before).
"""

from __future__ import annotations

from datetime import date, timedelta

NEW_RULES = date(2021, 8, 13)
ANCHOR_SPLIT = date(2022, 4, 1)


def add_working_days(d: date, n: int) -> date:
    step = 1 if n >= 0 else -1
    left = abs(n)
    while left:
        d += timedelta(days=step)
        if d.weekday() < 5:
            left -= 1
    return d


def add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m, day)
        except ValueError:
            continue
    return date(y, m, 28)


def allotment_date(issue_close: date, listing: date | None) -> date:
    """T+1 under T+3 listing (from Dec 2023), else the working day before listing."""
    if listing is None:
        return add_working_days(issue_close, 1)
    if listing <= add_working_days(issue_close, 4):
        return add_working_days(issue_close, 1)
    return add_working_days(listing, -1)


def expiries(issue_close: date, listing: date | None) -> list[tuple[date, str, str]]:
    """[(date, kind, label)] for one main-board IPO."""
    a = allotment_date(issue_close, listing)
    out: list[tuple[date, str, str]] = []
    if a >= ANCHOR_SPLIT:
        out.append((a + timedelta(days=30), "anchor_30", "Anchor lock-in ends for half the anchor shares (30 days)"))
        out.append((a + timedelta(days=90), "anchor_90", "Anchor lock-in ends for the other half (90 days)"))
    else:
        out.append((a + timedelta(days=30), "anchor_30", "Anchor lock-in ends (30 days)"))
    if a >= NEW_RULES:
        out.append((add_months(a, 6), "pre_ipo", "Lock-in ends for pre-IPO shareholders (6 months)"))
        out.append((add_months(a, 18), "promoter", "Promoters' minimum-contribution lock-in ends (18 months)"))
    else:
        out.append((add_months(a, 12), "pre_ipo", "Lock-in ends for pre-IPO shareholders (1 year)"))
        out.append((add_months(a, 36), "promoter", "Promoters' minimum-contribution lock-in ends (3 years)"))
    return out
