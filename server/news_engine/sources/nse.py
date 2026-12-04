"""NSE sources: corporate announcements (every Reg 30 filing) and the ASM/GSM
surveillance lists. Free public site endpoints; they need a warmed-up session
(cookies from the home page), which is kept between polls and renewed on 401/403."""

from __future__ import annotations

from datetime import date, datetime, timedelta

import httpx

from news_engine.clock import IST
from news_engine.model import PRIMARY, RawItem
from news_engine.sources.base import client

HOME = "https://www.nseindia.com"
ANN_PAGE = "https://www.nseindia.com/companies-listing/corporate-filings-announcements"
ANN_API = "https://www.nseindia.com/api/corporate-announcements"


def parse_time(raw: str | None) -> datetime | None:
    for fmt in ("%d-%b-%Y %H:%M:%S", "%d-%b-%Y %H:%M", "%Y-%m-%d %H:%M:%S", "%d-%m-%Y %H:%M:%S"):
        try:
            return datetime.strptime((raw or "").strip(), fmt).replace(tzinfo=IST)
        except ValueError:
            continue
    return None


def to_raw(r: dict, seen: datetime, *, backfilled: bool = False) -> RawItem | None:
    when = parse_time(r.get("an_dt") or r.get("exchdisstime") or r.get("sort_date"))
    symbol = (r.get("symbol") or "").strip().upper()
    if when is None or not symbol:
        return None
    disseminated = parse_time(r.get("exchdisstime")) or when
    native = str(r.get("seq_id") or f"{symbol}-{r.get('dt')}-{r.get('desc')}")
    return RawItem(
        source="nse_ann",
        native_id=native,
        published_at=disseminated,
        seen_at=seen if not backfilled else disseminated,
        title="",
        body=r.get("attchmntText") or "",
        category=(r.get("desc") or "").strip(),
        url=(r.get("attchmntFile") or "").strip() or None,
        kind="filing",
        family="nse",
        trust=PRIMARY,
        hints={"symbol": symbol, "isin": (r.get("sm_isin") or "").strip() or None, "name": r.get("sm_name")},
        backfilled=backfilled,
    )


class _Session:
    def __init__(self, referer: str) -> None:
        self.referer = referer
        self.http: httpx.Client | None = None

    def get(self, url: str) -> httpx.Response:
        if self.http is None:
            self.http = client(self.referer)
            self._warm()
        r = self.http.get(url)
        if r.status_code in (401, 403):
            self._warm()
            r = self.http.get(url)
        return r

    def _warm(self) -> None:
        for u in (HOME, self.referer):
            try:
                self.http.get(u)  # type: ignore[union-attr]
            except httpx.HTTPError:
                pass

    def reset(self) -> None:
        if self.http is not None:
            self.http.close()
        self.http = None


class NseAnnouncements:
    name = "nse_ann"
    family = "nse"
    trust = PRIMARY
    interval_s = 120
    fast_interval_s = 12

    def __init__(self) -> None:
        self._s = _Session(ANN_PAGE)

    def fetch(self, since: date, until: date) -> list[dict]:
        qs = f"index=equities&from_date={since:%d-%m-%Y}&to_date={until:%d-%m-%Y}"
        try:
            r = self._s.get(f"{ANN_API}?{qs}")
        except httpx.HTTPError:
            self._s.reset()
            raise
        if r.status_code != 200:
            self._s.reset()
            raise RuntimeError(f"NSE announcements HTTP {r.status_code}")
        data = r.json()
        if not isinstance(data, list):
            raise RuntimeError("NSE announcements: unexpected shape")
        return data

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        start = (since.astimezone(IST).date() if since else now.date()) - timedelta(days=0 if since else 1)
        rows = self.fetch(min(start, now.date()), now.date())
        return [x for x in (to_raw(r, now) for r in rows) if x is not None]


class NseSurveillance:
    """Entries into (and, between polls, exits from) the ASM and GSM lists."""

    name = "nse_surv"
    family = "nse"
    trust = PRIMARY
    interval_s = 3600
    fast_interval_s = 3600
    # The first poll sees everything already on the lists: that is state, not news.
    # The host should store it quietly (snapshot_first); later polls report entries.
    snapshot_first = True

    def __init__(self) -> None:
        self._s = _Session("https://www.nseindia.com/reports/asm")
        self._last: dict[str, set[tuple[str, str]]] = {}

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        out: list[RawItem] = []
        for kind, url in (("ASM", f"{HOME}/api/reportASM"), ("GSM", f"{HOME}/api/reportGSM")):
            r = self._s.get(url)
            if r.status_code != 200:
                raise RuntimeError(f"NSE {kind} HTTP {r.status_code}")
            data = r.json()
            rows = []
            if isinstance(data, dict):
                for part in data.values():
                    if isinstance(part, dict):
                        rows.extend(part.get("data") or [])
            elif isinstance(data, list):
                rows = data
            current: set[tuple[str, str]] = set()
            for row in rows:
                sym = (row.get("symbol") or "").strip().upper()
                stage = (row.get("survDesc") or row.get("survCode") or row.get("gsmStage") or "").strip()
                if not sym:
                    continue
                current.add((sym, stage))
                out.append(RawItem(
                    source=self.name, native_id=f"{kind}:{sym}:{stage}"[:200], published_at=now, seen_at=now,
                    title=f"{sym} in {kind}: {stage}", category=kind, kind="data", family="nse", trust=PRIMARY,
                    hints={"symbol": sym, "isin": row.get("isin")},
                    data={"type": "surveillance", "direction": -1, "list": kind, "stage": stage},
                ))
            before = self._last.get(kind)
            if before is not None:
                gone = {s for s, _ in before} - {s for s, _ in current}
                for sym in sorted(gone):
                    out.append(RawItem(
                        source=self.name, native_id=f"exit:{kind}:{sym}:{now.date()}", published_at=now, seen_at=now,
                        title=f"{sym} out of {kind}", category=kind, kind="data", family="nse", trust=PRIMARY,
                        hints={"symbol": sym}, data={"type": "surveillance", "direction": 1, "list": kind, "stage": "exit"},
                    ))
            self._last[kind] = current
        return out
