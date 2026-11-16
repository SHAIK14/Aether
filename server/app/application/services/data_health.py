"""Is the data actually arriving? Checks what each source produced, not whether
its job reported success (a job can succeed and write nothing: BSE answered
403 for a week and every run said "success, 0 rows").

evaluate() is pure. read_latest() runs one query. Used by GET /meta/data-health
(dashboard banner) and scripts/scheduler_tick.py (fails the GitHub Actions run).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

IST = timezone(timedelta(hours=5, minutes=30))

# key, label, how many calendar days it may trail the reference.
# Reference is the latest price date for "prices"-anchored rows, today for the rest.
AFTER_PRICES: tuple[tuple[str, str, int], ...] = (
    ("metrics", "Nightly metrics", 0),
    ("signal_history", "Signal history", 0),
    ("index_prices", "Index prices", 0),
    ("sector_index", "Sector indices", 0),
    ("stock_events", "Burst and gap events", 4),
    ("fii", "FII / DII flows", 4),
    ("fno", "F&O open interest", 4),
    ("deals", "Bulk and block deals", 5),
)
AFTER_TODAY: tuple[tuple[str, str, int], ...] = (
    ("catalysts", "NSE announcements (catalysts)", 4),
    ("news", "News headlines", 2),
    ("documents", "Concall and presentation filings", 6),
    ("insider", "Insider trades", 7),
)
MAX_UNLOADED_RESULTS = 300
MAX_UNREAD_TRANSCRIPTS = 60

_LATEST = text(
    """
    SELECT
      (SELECT max(trading_date) FROM daily_prices) AS prices,
      (SELECT max(asof_date) FROM daily_metrics) AS metrics,
      (SELECT max(d) FROM signal_history) AS signal_history,
      (SELECT max(trading_date) FROM index_prices) AS index_prices,
      (SELECT max(trading_date) FROM sector_index_daily) AS sector_index,
      (SELECT max(event_date) FROM stock_events) AS stock_events,
      (SELECT max(trade_date) FROM fii_daily) AS fii,
      (SELECT max(trade_date) FROM fno_daily) AS fno,
      (SELECT max(trade_date) FROM smart_deals) AS deals,
      (SELECT max(event_date) FROM catalysts) AS catalysts,
      (SELECT (max(published_at) AT TIME ZONE 'Asia/Kolkata')::date FROM news) AS news,
      (SELECT (max(broadcast_at) AT TIME ZONE 'Asia/Kolkata')::date FROM corp_documents) AS documents,
      (SELECT max(intimation_date) FROM insider_trades) AS insider,
      -- Results filed over 10 days ago whose quarter still has no sales figure.
      (SELECT count(DISTINCT f.symbol) FROM nse_filings f
         JOIN symbols s ON s.symbol = f.symbol AND s.is_active
        WHERE f.broadcast_at BETWEEN now() - interval '45 days' AND now() - interval '10 days'
          AND f.period_end IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM fundamentals_period p
              WHERE p.symbol_id = s.id AND p.period_type = 'Q'
                AND p.period_end >= f.period_end AND p.sales_cr IS NOT NULL)) AS unloaded_results,
      -- Transcripts listed over 3 days ago and never read (duplicates of a read filing excluded).
      (SELECT count(*) FROM corp_documents d
        WHERE d.kind = 'transcript' AND d.text_status IS NULL
          AND d.broadcast_at BETWEEN now() - interval '30 days' AND now() - interval '3 days'
          AND NOT EXISTS (
              SELECT 1 FROM corp_documents o
              WHERE o.symbol_id = d.symbol_id AND o.kind = 'transcript'
                AND o.broadcast_at = d.broadcast_at AND o.text_status IS NOT NULL)) AS unread_transcripts
    """
)


def expected_session(now: datetime) -> date:
    """The last session that should be fully loaded: today after 21:30 IST on a
    weekday, otherwise the previous weekday. Exchange holidays are not known
    here; the three days of slack in evaluate() absorbs a single one."""
    d = now.date() if now.weekday() < 5 and (now.hour, now.minute) >= (21, 30) else now.date() - timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def evaluate(latest: dict, now: datetime) -> list[dict]:
    """One row per check: {key, label, ok, latest, message}."""
    out: list[dict] = []

    def add(key: str, label: str, ok: bool, value, message: str) -> None:
        out.append({"key": key, "label": label, "ok": ok, "latest": value, "message": "" if ok else message})

    prices = latest.get("prices")
    expected = expected_session(now)
    add(
        "prices", "Daily prices", prices is not None and (expected - prices).days <= 3, prices,
        f"last loaded for {prices}, expected {expected}",
    )
    for key, label, slack in AFTER_PRICES:
        v = latest.get(key)
        ok = v is not None and prices is not None and (prices - v).days <= slack
        add(key, label, ok, v, f"stops at {v} but prices go to {prices}")
    today = now.date()
    for key, label, slack in AFTER_TODAY:
        v = latest.get(key)
        ok = v is not None and (today - v).days <= slack
        add(key, label, ok, v, f"nothing new since {v}")
    n = int(latest.get("unloaded_results") or 0)
    add(
        "results", "Quarterly results numbers", n <= MAX_UNLOADED_RESULTS, n,
        f"{n} companies filed results over 10 days ago but their numbers are not loaded",
    )
    n = int(latest.get("unread_transcripts") or 0)
    add(
        "transcripts", "Concall transcripts read", n <= MAX_UNREAD_TRANSCRIPTS, n,
        f"{n} transcripts listed over 3 days ago have not been read",
    )
    return out


async def read_latest(session: AsyncSession) -> dict:
    row = (await session.execute(_LATEST)).one()
    return dict(row._mapping)


async def data_health(session: AsyncSession, now: datetime | None = None) -> dict:
    now = now or datetime.now(IST)
    checks = evaluate(await read_latest(session), now)
    problems = [c for c in checks if not c["ok"]]
    return {"ok": not problems, "checked_at": now, "problems": problems, "checks": checks}
