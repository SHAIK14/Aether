"""BSE corporate announcements, from BSE's free public site API. The NSE feed's backup
and second witness: the same filing on both exchanges merges into one story.

Unofficial endpoints (they can change without notice). BSE scrip codes are mapped to
ISINs with BSE's own scrip list, fetched once a day, so the host can resolve them."""

from __future__ import annotations

from datetime import date, datetime, timedelta

import httpx

from news_engine.clock import IST
from news_engine.model import PRIMARY, RawItem
from news_engine.sources.base import client

HOME = "https://www.bseindia.com"
API = "https://api.bseindia.com/BseIndiaAPI/api"
MAX_PAGES = 40


def parse_time(raw: str | None) -> datetime | None:
    if not raw:
        return None
    raw = raw.strip()[:19]
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S", "%d/%m/%Y %H:%M:%S"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=IST)
        except ValueError:
            continue
    return None


def attachment_url(name: str | None, when: datetime | None) -> str | None:
    if not name:
        return None
    # Recent files sit under AttachLive; older ones under AttachHis.
    folder = "AttachLive" if when and (datetime.now(IST) - when).days <= 1 else "AttachHis"
    return f"https://www.bseindia.com/xml-data/corpfiling/{folder}/{name}"


def to_raw(r: dict, scrips: dict[str, dict], seen: datetime, *, backfilled: bool = False) -> RawItem | None:
    when = parse_time(r.get("DissemDT") or r.get("NEWS_DT") or r.get("DT_TM"))
    code = str(r.get("SCRIP_CD") or "").strip()
    if when is None or not code or not r.get("NEWSID"):
        return None
    meta = scrips.get(code, {})
    headline = (r.get("HEADLINE") or "").strip()
    sub = (r.get("NEWSSUB") or "").strip()
    more = (r.get("MORE") or "").strip()
    return RawItem(
        source="bse_ann",
        native_id=str(r["NEWSID"]),
        published_at=when,
        seen_at=seen if not backfilled else when,
        title=headline or sub,
        body=" ".join(x for x in (headline, sub, more) if x),
        category=(r.get("SUBCATNAME") or r.get("CATEGORYNAME") or "").strip(),
        url=attachment_url(r.get("ATTACHMENTNAME"), when),
        kind="filing",
        family="bse",
        trust=PRIMARY,
        hints={"bse_code": code, "isin": meta.get("isin"), "symbol": meta.get("symbol"), "name": r.get("SLONGNAME")},
        data={"subcategory": r.get("SUBCATNAME") or "", "category": r.get("CATEGORYNAME") or ""},
        backfilled=backfilled,
    )


class BseAnnouncements:
    name = "bse_ann"
    family = "bse"
    trust = PRIMARY
    interval_s = 180
    fast_interval_s = 25

    def __init__(self) -> None:
        self._http: httpx.Client | None = None
        self._scrips: dict[str, dict] = {}
        self._scrips_day: date | None = None
        self._seen_ids: set[str] = set()

    def _client(self) -> httpx.Client:
        if self._http is None:
            self._http = client(HOME + "/")
            self._http.headers["Origin"] = HOME
            try:
                self._http.get(HOME)
            except httpx.HTTPError:
                pass
        return self._http

    def _get(self, url: str) -> dict | list:
        c = self._client()
        r = c.get(url)
        if r.status_code != 200 or not r.headers.get("content-type", "").startswith(("application/json", "text/json", "text/plain")):
            if self._http:
                self._http.close()
            self._http = None
            raise RuntimeError(f"BSE HTTP {r.status_code}")
        return r.json()

    def scrips(self) -> dict[str, dict]:
        today = datetime.now(IST).date()
        if self._scrips and self._scrips_day == today:
            return self._scrips
        rows = self._get(f"{API}/ListofScripData/w?Group=&Scripcode=&industry=&segment=Equity&status=Active")
        out = {}
        for r in rows if isinstance(rows, list) else []:
            code = str(r.get("SCRIP_CD") or "").strip()
            if code:
                out[code] = {"isin": (r.get("ISIN_NUMBER") or "").strip() or None, "symbol": (r.get("scrip_id") or "").strip().upper() or None}
        if out:
            self._scrips, self._scrips_day = out, today
        return self._scrips

    def fetch(self, start: date, end: date, *, stop_at_known: bool) -> list[dict]:
        rows: list[dict] = []
        for page in range(1, MAX_PAGES + 1):
            url = (
                f"{API}/AnnSubCategoryGetData/w?pageno={page}&strCat=-1&strPrevDate={start:%Y%m%d}"
                f"&strScrip=&strSearch=P&strToDate={end:%Y%m%d}&strType=C&subcategory=-1"
            )
            data = self._get(url)
            table = data.get("Table") if isinstance(data, dict) else None
            if not table:
                break
            rows.extend(table)
            if stop_at_known and any(str(r.get("NEWSID")) in self._seen_ids for r in table):
                break
            total = table[0].get("TotalPageCnt") or 1
            if page >= int(total):
                break
        return rows

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        start = since.astimezone(IST).date() if since else now.date() - timedelta(days=1)
        try:
            scrips = self.scrips()
        except Exception:  # noqa: BLE001 -- announcements still useful without the map
            scrips = self._scrips
        # The API answers one day per query; a range of days comes back empty.
        rows: list[dict] = []
        day = max(min(start, now.date()), now.date() - timedelta(days=3))
        while day <= now.date():
            rows.extend(self.fetch(day, day, stop_at_known=bool(self._seen_ids) and day == now.date()))
            day += timedelta(days=1)
        out = [x for x in (to_raw(r, scrips, now) for r in rows) if x is not None]
        self._seen_ids = ({x.native_id for x in out} | self._seen_ids) if len(self._seen_ids) < 20000 else {x.native_id for x in out}
        return out
