"""Two free market-structure sources.

NiftyIndexChanges: NSE Indices' press releases (niftyindices.com) on inclusions and
exclusions, read from the PDF. Fixed-income, bond, SME and launch notices are skipped.

IpoLockins: NSE's list of past IPOs (main board), turned into lock-in expiry dates by
SEBI's rules (news_engine/lockins.py). Past dates become events (so their price effect
is measured); future dates go to the calendar through upcoming().
"""

from __future__ import annotations

import hashlib
import io
import re
import time
from datetime import date, datetime, timedelta

from news_engine.clock import IST
from news_engine.lockins import expiries
from news_engine.model import PRIMARY, RawItem
from news_engine.sources.base import client

NIFTY = "https://www.niftyindices.com"
_ITEM = re.compile(r'data-date="([^"]+)"[^>]*>\s*<p>[^<]*</p>\s*<a href=\'([^\']+)\'[^>]*>([^<]+)</a>')
_SKIP = re.compile(r"fixed income|bond|g-sec|t-bill|sdl|maturity|launch|sme emerge|methodology|criteria|consultation|corrigendum|holiday|webinar|award", re.I)
_WANT = re.compile(r"replacement|inclusion|exclusion|changes? in (?:nifty )?indices|periodic review|reconstitution|rebalanc", re.I)
_SECTION = re.compile(r"^\s*\d+\)\s*(Nifty[^:\n]{1,60}?):?\s*$", re.M)
_INDEX_LINE = re.compile(r"^\s*\d+\s+(Nifty [A-Za-z0-9&\- ]{2,50}?)\s*$", re.M)
_PAREN_SYMBOL = re.compile(r"\(([A-Z][A-Z0-9&\-]{1,19})\)")
_ONE = re.compile(r"^(Exclusion|Inclusion)s? of ", re.I)
_EFFECTIVE = re.compile(r"(?:effective|w\.e\.f\.?)\s+(?:from\s+)?((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})", re.I)
_ROW_SYMBOL = re.compile(r"^\s*\d+\s+.+?\s([A-Z][A-Z0-9&\-]{1,19})\*?#*\s*$")
_REMARK = re.compile(r"\b([A-Z][A-Z0-9&\-]{1,19})\*?#*\s+(Inclusion|Exclusion)\b(?!\s+revoked)")
_INDEX_IN_ROW = re.compile(r"^\s*\d+\s+(Nifty [A-Za-z0-9&\- ]+?)\s+[A-Z][a-z]")
MAJOR = ("Nifty 50", "Nifty Next 50", "Nifty Bank", "Nifty 100", "Nifty 200", "Nifty 500", "Nifty Midcap 150", "Nifty Midcap 100", "Nifty Midcap 50", "Nifty Smallcap 250", "Nifty Smallcap 100")


def _pdf_text(blob: bytes) -> str:
    from pypdf import PdfReader

    return "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(blob)).pages[:12])


def parse_changes(text: str, title: str = "") -> list[dict]:
    """[{index, action, symbol}] from a press release's text (three formats: index
    sections with company tables, a remarks table, and one-company notices)."""
    out: list[dict] = []
    one = _ONE.match(title.strip())
    if one:
        m = _PAREN_SYMBOL.search(text)
        if m:
            action = one.group(1).lower()
            for idx in _INDEX_LINE.findall(text) or ["Nifty indices"]:
                out.append({"index": idx.strip(), "action": action, "symbol": m.group(1)})
            return out
    parts = _SECTION.split(text)
    if len(parts) > 1:
        for i in range(1, len(parts), 2):
            index = re.sub(r"\s+", " ", parts[i]).strip()
            action = None
            for line in parts[i + 1].splitlines():
                low = line.lower()
                if "being excluded" in low or "following compan" in low and "exclu" in low:
                    action = "exclusion"
                elif "being included" in low or "following compan" in low and "inclu" in low:
                    action = "inclusion"
                elif low.startswith("no inclusion") or low.startswith("no exclusion"):
                    continue
                m = _ROW_SYMBOL.match(line)
                if m and action and not line.strip().lower().startswith("sr"):
                    out.append({"index": index, "action": action, "symbol": m.group(1)})
    for line in text.splitlines():  # the remarks-table format
        idx = _INDEX_IN_ROW.match(line)
        for m in _REMARK.finditer(line):
            out.append({"index": idx.group(1).strip() if idx else "Nifty indices", "action": m.group(2).lower(), "symbol": m.group(1)})
    seen, uniq = set(), []
    for c in out:
        k = (c["index"], c["action"], c["symbol"])
        if k not in seen:
            seen.add(k)
            uniq.append(c)
    return uniq


def _date(s: str) -> date | None:
    for fmt in ("%B %d, %Y", "%B %d %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(re.sub(r"\s+", " ", s.strip()), fmt).date()
        except ValueError:
            continue
    return None


class NiftyIndexChanges:
    name = "nifty_idx"
    family = "nse"
    trust = PRIMARY
    interval_s = 3 * 3600
    fast_interval_s = 3600

    def __init__(self) -> None:
        self._read: set[str] = set()

    def releases(self, since: date) -> list[tuple[date, str, str]]:
        with client(NIFTY + "/", accept="text/html,*/*") as c:
            t = c.get(f"{NIFTY}/press-release").text
        out = []
        for d, url, title in _ITEM.findall(t):
            try:
                day = datetime.strptime(d.strip(), "%b %d, %Y").date()
            except ValueError:
                continue
            title = re.sub(r"\s+", " ", title).replace("&amp;", "&").strip()
            if day >= since and _WANT.search(title) and not _SKIP.search(title):
                out.append((day, url, title))
        return out

    def items_for(self, day: date, url: str, title: str, blob: bytes, seen: datetime) -> list[RawItem]:
        text = _pdf_text(blob)
        m = _EFFECTIVE.search(title) or _EFFECTIVE.search(text)  # the title names this notice's own date
        eff = _date(m.group(1)) if m else None
        when = datetime.combine(day, datetime.min.time(), tzinfo=IST).replace(hour=19)
        out = []
        by_symbol: dict[tuple[str, str], list[str]] = {}
        for c in parse_changes(text, title):
            by_symbol.setdefault((c["symbol"], c["action"]), []).append(c["index"])
        for (sym, action), indices in by_symbol.items():
            major = [i for i in indices if i in MAJOR] or indices
            label = ", ".join(major[:4]) + (f" and {len(indices) - len(major[:4])} more" if len(indices) > len(major[:4]) else "")
            out.append(RawItem(
                source=self.name, native_id=f"{url.rsplit('/', 1)[-1]}:{sym}:{action}", published_at=when, seen_at=seen,
                title=f"{sym} {'added to' if action == 'inclusion' else 'removed from'} {label}" + (f" w.e.f. {eff:%d %b %Y}" if eff else ""),
                url=NIFTY + url, kind="data", family="nse", trust=PRIMARY, category="Index change", hints={"symbol": sym},
                data={"type": "index_change", "direction": 1 if action == "inclusion" else -1, "action": action, "indices": indices,
                      "major": [i for i in indices if i in MAJOR], "effective": eff.isoformat() if eff else None, "release": title},
            ))
        return out

    def poll(self, since: datetime | None, *, history_from: date | None = None) -> list[RawItem]:
        now = datetime.now(IST)
        start = history_from or ((since.astimezone(IST).date() if since else now.date()) - timedelta(days=21))
        out: list[RawItem] = []
        with client(NIFTY + "/", accept="application/pdf,*/*") as c:
            for day, url, title in self.releases(start):
                if url in self._read:
                    continue
                r = c.get(NIFTY + url)
                if r.status_code != 200 or not r.content.startswith(b"%PDF"):
                    continue
                try:
                    out.extend(self.items_for(day, url, title, r.content, now))
                except Exception:  # noqa: BLE001 -- one unreadable PDF must not stop the rest
                    pass
                self._read.add(url)
                if history_from:
                    time.sleep(0.5)
        return out


class IpoLockins:
    name = "ipo_lockin"
    family = "nse"
    trust = PRIMARY
    interval_s = 12 * 3600
    fast_interval_s = 12 * 3600
    API = "https://www.nseindia.com/api/public-past-issues"
    PAGE = "https://www.nseindia.com/market-data/all-upcoming-issues-ipo"

    def issues(self) -> list[dict]:
        with client(self.PAGE) as c:
            for u in ("https://www.nseindia.com", self.PAGE):
                try:
                    c.get(u)
                except Exception:  # noqa: BLE001
                    pass
            r = c.get(self.API)
            if r.status_code != 200:
                raise RuntimeError(f"NSE past issues HTTP {r.status_code}")
            rows = r.json()
        out = []
        for x in rows if isinstance(rows, list) else []:
            if x.get("securityType") != "Equity" or not x.get("symbol"):
                continue
            try:
                close = datetime.strptime(x["ipoEndDate"].title(), "%d-%b-%Y").date()
            except (KeyError, ValueError):
                continue
            try:
                listing = datetime.strptime(x.get("listingDate", "").title(), "%d-%b-%Y").date()
            except ValueError:
                listing = None
            out.append({"symbol": x["symbol"].strip().upper(), "company": x.get("company") or x.get("companyName"), "close": close, "listing": listing})
        return out

    def schedule(self) -> list[dict]:
        out = []
        for i in self.issues():
            if i["listing"] is None:
                continue
            for d, kind, label in expiries(i["close"], i["listing"]):
                out.append({**i, "date": d, "kind": kind, "label": label})
        return out

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        out = []
        for s in self.schedule():
            if s["date"] > now.date():
                continue
            when = datetime.combine(s["date"], datetime.min.time(), tzinfo=IST).replace(hour=9)
            nid = hashlib.md5(f"{s['symbol']}:{s['kind']}:{s['date']}".encode()).hexdigest()
            out.append(RawItem(
                source=self.name, native_id=nid, published_at=when, seen_at=when, title=f"{s['symbol']}: {s['label']} (about {s['date']:%d %b %Y}, by SEBI rules)",
                kind="data", family="nse", trust=PRIMARY, category="IPO lock-in", hints={"symbol": s["symbol"]},
                data={"type": "lockin_expiry", "direction": 0, "kind": s["kind"], "listing": s["listing"].isoformat(), "date": s["date"].isoformat(), "computed": True},
                backfilled=True,
            ))
        return out
