"""TejHQ indian-markets — NSE EOD Parquet from Hugging Face.

Dataset: https://huggingface.co/datasets/tejhq/indian-markets

Actual layout (README hive-by-day is outdated):
  nse/year=YYYY/nse_YYYY.parquet
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

import pandas as pd
import pyarrow.parquet as pq
from huggingface_hub import hf_hub_download
from huggingface_hub.errors import EntryNotFoundError, HfHubHTTPError

try:
    from huggingface_hub.errors import RemoteEntryNotFoundError
except ImportError:  # older hub
    RemoteEntryNotFoundError = EntryNotFoundError  # type: ignore[misc, assignment]

HF_REPO = "tejhq/indian-markets"
EQUITY_SERIES = frozenset({"EQ", "BE", "BZ"})


@dataclass(frozen=True, slots=True)
class TejDailyBar:
    trading_date: date
    symbol: str
    series: str
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    prev_close: Decimal | None


class TejMarketsClient:
    """Load NSE yearly Parquet files from Hugging Face and slice by date."""

    def __init__(self) -> None:
        self._year_cache: dict[int, object] = {}  # year → pandas DataFrame | None

    def year_path(self, year: int) -> str:
        return f"nse/year={year}/nse_{year}.parquet"

    def _load_year_df(self, year: int):
        if year in self._year_cache:
            return self._year_cache[year]
        rel = self.year_path(year)
        try:
            local = hf_hub_download(HF_REPO, rel, repo_type="dataset")
        except (EntryNotFoundError, RemoteEntryNotFoundError, HfHubHTTPError) as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status == 404 or "404" in str(exc) or "Entry Not Found" in str(exc):
                self._year_cache[year] = None
                return None
            raise
        table = pq.read_table(local)
        df = table.to_pandas()
        if "series" in df.columns:
            df = df[df["series"].isin(EQUITY_SERIES)].copy()
        df["date"] = pd.to_datetime(df["date"]).dt.date
        self._year_cache[year] = df
        return df

    def fetch_day(self, trading_date: date) -> list[TejDailyBar] | None:
        df = self._load_year_df(trading_date.year)
        if df is None or df.empty:
            return None
        day = df[df["date"] == trading_date]
        if day.empty:
            return None
        return _dataframe_to_bars(day)

    def fetch_range(self, from_date: date, to_date: date) -> list[TejDailyBar]:
        """All equity bars in [from_date, to_date] inclusive."""
        bars: list[TejDailyBar] = []
        for year in range(from_date.year, to_date.year + 1):
            df = self._load_year_df(year)
            if df is None or df.empty:
                continue
            slice_df = df[(df["date"] >= from_date) & (df["date"] <= to_date)]
            if slice_df.empty:
                continue
            bars.extend(_dataframe_to_bars(slice_df))
        return bars

    def available_sessions(self, from_date: date, to_date: date) -> list[date]:
        sessions: set[date] = set()
        for year in range(from_date.year, to_date.year + 1):
            df = self._load_year_df(year)
            if df is None or df.empty:
                continue
            for d in df["date"].unique():
                if from_date <= d <= to_date:
                    sessions.add(d)
        return sorted(sessions)


def _dataframe_to_bars(df: pd.DataFrame) -> list[TejDailyBar]:
    bars: list[TejDailyBar] = []
    for row in df.itertuples(index=False):
        symbol = str(getattr(row, "symbol")).strip().upper()
        if not symbol:
            continue
        series = str(getattr(row, "series", "EQ") or "EQ").strip().upper()
        try:
            o = Decimal(str(getattr(row, "open")))
            h = Decimal(str(getattr(row, "high")))
            lo = Decimal(str(getattr(row, "low")))
            c = Decimal(str(getattr(row, "close")))
        except Exception:
            continue
        vol = int(getattr(row, "volume") or 0)
        prev = None
        raw_prev = getattr(row, "prev_close", None)
        if raw_prev is not None and str(raw_prev) not in ("", "nan", "None"):
            try:
                prev = Decimal(str(raw_prev))
            except Exception:
                prev = None
        trading_date = getattr(row, "date")
        if hasattr(trading_date, "date") and not isinstance(trading_date, date):
            trading_date = trading_date.date()
        bars.append(
            TejDailyBar(
                trading_date=trading_date,
                symbol=symbol,
                series=series,
                open=o,
                high=h,
                low=lo,
                close=c,
                volume=vol,
                prev_close=prev,
            )
        )
    return bars


def iter_calendar_days(from_date: date, to_date: date):
    d = from_date
    while d <= to_date:
        yield d
        d += timedelta(days=1)
