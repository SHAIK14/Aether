"""NSE CM-UDiFF Common Bhavcopy Final — official daily EOD equity zip.

Legacy CSV bhavcopy discontinued 2024-07-08. Current archive pattern:

  https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_YYYYMMDD_F_0000.csv.zip

Warm a session against nseindia.com first (cookie/UA), then download the zip.
"""

from __future__ import annotations

import csv
import io
import logging
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from zipfile import BadZipFile, ZipFile

import httpx

logger = logging.getLogger(__name__)

EQUITY_SERIES = frozenset({"EQ", "BE", "BZ"})
ARCHIVE_URL = (
    "https://nsearchives.nseindia.com/content/cm/"
    "BhavCopy_NSE_CM_0_0_0_{ymd}_F_0000.csv.zip"
)
WARM_URLS = (
    "https://www.nseindia.com/all-reports",
    "https://www.nseindia.com",
)
DEFAULT_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


@dataclass(frozen=True, slots=True)
class NseDailyBar:
    trading_date: date
    symbol: str
    series: str
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    prev_close: Decimal | None


class NseUdiffError(RuntimeError):
    """Download or parse failure for a CM-UDiFF day."""


class NseUdiffClient:
    """Download + parse one trading day's CM-UDiFF equity bhavcopy."""

    def __init__(
        self,
        *,
        timeout: float = 60.0,
        user_agent: str = DEFAULT_UA,
    ) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": user_agent,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.nseindia.com/all-reports",
        }
        self._warmed = False

    def archive_url(self, trading_date: date) -> str:
        return ARCHIVE_URL.format(ymd=trading_date.strftime("%Y%m%d"))

    def fetch_day(self, trading_date: date) -> list[NseDailyBar] | None:
        """Return equity bars for the day, or None if no file (weekend/holiday/404)."""
        if trading_date.weekday() >= 5:
            return None
        raw = self._download_zip(trading_date)
        if raw is None:
            return None
        return parse_udiff_zip(raw, expected_date=trading_date)

    def fetch_range(self, from_date: date, to_date: date) -> list[NseDailyBar]:
        bars: list[NseDailyBar] = []
        for day in iter_calendar_days(from_date, to_date):
            day_bars = self.fetch_day(day)
            if day_bars:
                bars.extend(day_bars)
        return bars

    def available_sessions(self, from_date: date, to_date: date) -> list[date]:
        sessions: list[date] = []
        for day in iter_calendar_days(from_date, to_date):
            if day.weekday() >= 5:
                continue
            raw = self._download_zip(day)
            if raw is not None:
                sessions.append(day)
        return sessions

    def _ensure_warm(self, client: httpx.Client) -> None:
        if self._warmed:
            return
        for url in WARM_URLS:
            try:
                client.get(url)
            except httpx.HTTPError as exc:
                logger.debug("NSE warm %s failed: %s", url, exc)
        self._warmed = True

    def _download_zip(self, trading_date: date) -> bytes | None:
        url = self.archive_url(trading_date)
        with httpx.Client(
            headers=self._headers,
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            self._ensure_warm(client)
            try:
                resp = client.get(url)
            except httpx.HTTPError as exc:
                raise NseUdiffError(f"NSE UDiFF download failed for {trading_date}: {exc}") from exc

            if resp.status_code == 404:
                return None
            if resp.status_code == 403:
                # Re-warm once and retry
                self._warmed = False
                self._ensure_warm(client)
                try:
                    resp = client.get(url)
                except httpx.HTTPError as exc:
                    raise NseUdiffError(
                        f"NSE UDiFF download failed for {trading_date}: {exc}"
                    ) from exc
                if resp.status_code == 404:
                    return None
                if resp.status_code != 200:
                    raise NseUdiffError(
                        f"NSE UDiFF HTTP {resp.status_code} for {trading_date} ({url})"
                    )
            elif resp.status_code != 200:
                raise NseUdiffError(
                    f"NSE UDiFF HTTP {resp.status_code} for {trading_date} ({url})"
                )

            body = resp.content
            if len(body) < 100 or body[:2] != b"PK":
                # Sometimes HTML error pages return 200
                if b"<html" in body[:500].lower():
                    raise NseUdiffError(
                        f"NSE UDiFF returned HTML instead of zip for {trading_date}"
                    )
                return None
            return body


def parse_udiff_zip(raw: bytes, *, expected_date: date | None = None) -> list[NseDailyBar]:
    try:
        with ZipFile(io.BytesIO(raw)) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
            if not names:
                raise NseUdiffError("UDiFF zip has no CSV member")
            with zf.open(names[0]) as fh:
                text = io.TextIOWrapper(fh, encoding="utf-8", errors="replace", newline="")
                return parse_udiff_csv(text, expected_date=expected_date)
    except BadZipFile as exc:
        raise NseUdiffError("Invalid UDiFF zip") from exc


def parse_udiff_csv(
    text_stream,
    *,
    expected_date: date | None = None,
) -> list[NseDailyBar]:
    reader = csv.DictReader(text_stream)
    if not reader.fieldnames or "TckrSymb" not in reader.fieldnames:
        raise NseUdiffError(
            f"Unexpected UDiFF headers: {reader.fieldnames!r}"
        )

    bars: list[NseDailyBar] = []
    for row in reader:
        series = (row.get("SctySrs") or "").strip().upper()
        if series not in EQUITY_SERIES:
            continue
        symbol = (row.get("TckrSymb") or "").strip().upper()
        if not symbol:
            continue

        trad = _parse_date(row.get("TradDt") or row.get("BizDt"))
        if trad is None:
            continue
        if expected_date is not None and trad != expected_date:
            # Keep row if dates differ only by whitespace issues; else skip mismatch
            continue

        try:
            o = _dec(row.get("OpnPric"))
            h = _dec(row.get("HghPric"))
            lo = _dec(row.get("LwPric"))
            c = _dec(row.get("ClsPric"))
        except (InvalidOperation, TypeError, ValueError):
            continue
        if None in (o, h, lo, c):
            continue

        vol_raw = (row.get("TtlTradgVol") or "0").strip()
        try:
            volume = int(Decimal(vol_raw)) if vol_raw else 0
        except (InvalidOperation, ValueError):
            volume = 0

        prev = None
        try:
            prev = _dec(row.get("PrvsClsgPric"))
        except (InvalidOperation, TypeError, ValueError):
            prev = None

        bars.append(
            NseDailyBar(
                trading_date=trad,
                symbol=symbol,
                series=series,
                open=o,
                high=h,
                low=lo,
                close=c,
                volume=volume,
                prev_close=prev,
            )
        )
    return bars


def _dec(raw: str | None) -> Decimal | None:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    return Decimal(s)


def _parse_date(raw: str | None) -> date | None:
    if not raw:
        return None
    s = raw.strip()[:10]
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def iter_calendar_days(from_date: date, to_date: date):
    d = from_date
    while d <= to_date:
        yield d
        d += timedelta(days=1)
