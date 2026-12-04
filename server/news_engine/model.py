"""The engine's data shapes. Plain dataclasses, no I/O.

RawItem   what a source hands in (one filing, one headline, one data row)
Item      the normalised item, with its entities
Event     one classified happening for one company (or a sector), scored
Story     one real-world happening; every item and source that reported it
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

# Source trust tiers. Filings are the truth (docs/NEWS_ENGINE.md §4).
PRIMARY = "primary"  # exchange filings and exchange data feeds
SECONDARY = "secondary"  # publishers, government releases
TERTIARY = "tertiary"  # aggregators

TRUST_RANK = {PRIMARY: 0, SECONDARY: 1, TERTIARY: 2}


@dataclass(slots=True)
class RawItem:
    source: str  # source name, e.g. "nse_ann"
    native_id: str  # the source's own id
    published_at: datetime  # tz-aware; when the source says it was published
    seen_at: datetime  # tz-aware; when we first saw it
    title: str
    body: str = ""  # filings only; never article text from publishers
    category: str = ""  # the source's own category
    url: str | None = None
    kind: str = "filing"  # filing | news | data
    family: str = ""  # nse | bse | news | gov | sebi | data (same family = same publisher)
    trust: str = PRIMARY
    hints: dict[str, Any] = field(default_factory=dict)  # symbol, isin, bse_code, entity, sector, name
    data: dict[str, Any] = field(default_factory=dict)  # structured fields (insider trade size, ...)
    backfilled: bool = False  # True when seen_at was not observed live

    @property
    def id(self) -> str:
        return f"{self.source}:{self.native_id}"


@dataclass(slots=True)
class Item:
    id: str
    source: str
    family: str
    trust: str
    kind: str
    published_at: datetime
    seen_at: datetime
    title: str
    body: str
    category: str
    url: str | None
    data: dict[str, Any]
    hints: dict[str, Any]
    hash: str
    backfilled: bool = False
    entities: list[tuple[str, int]] = field(default_factory=list)  # (entity id, relevance 0-100)
    sectors: list[str] = field(default_factory=list)  # for items that name no company

    @property
    def text(self) -> str:
        return f"{self.title}. {self.body}" if self.body and self.body != self.title else self.title


@dataclass(slots=True)
class Event:
    id: str
    item_id: str
    entity: str  # entity id, or "sector:<name>" / "market"
    type: str
    group: str
    direction: int  # +1, -1, 0
    facts: dict[str, Any]
    rule: str  # which classifier rule fired
    published_at: datetime
    seen_at: datetime
    trust: str
    family: str
    relevance: int = 100
    size_tier: str | None = None  # small | medium | large
    size_pct: float | None = None
    size_base: str | None = None  # "sales" | "mcap"
    priority: int = 0
    score: dict[str, Any] = field(default_factory=dict)  # the shown parts of the priority
    story_id: str | None = None
    novelty: bool = True  # first item of its story
    confirmed: bool = True  # backed by a primary source
    line: str = ""  # one readable line (Writer plug)
    title: str = ""
    url: str | None = None
    backfilled: bool = False


@dataclass(slots=True)
class Story:
    id: str
    entity: str
    type: str
    first_seen: datetime
    last_seen: datetime
    first_source: str
    families: set[str] = field(default_factory=set)
    sources: set[str] = field(default_factory=set)
    item_ids: list[str] = field(default_factory=list)
    confirmed: bool = False
    amount_cr: float | None = None
    signature: tuple[int, ...] = ()
    title: str = ""
    priority: int = 0
    direction: int = 0
    day: str = ""  # IST date of the first item, for same-day grouping
    changed: str = ""  # "new" | "source" | "confirmed" | "" (for the alert step)


@dataclass(slots=True)
class Link:
    src: str  # event id
    dst: str  # event id
    kind: str  # order_to_book | guidance_to_result | news_to_filing | pledge_release | raise_allot | sector_cluster


@dataclass(slots=True)
class Batch:
    """What one pipeline run produced."""

    items: list[Item] = field(default_factory=list)
    events: list[Event] = field(default_factory=list)
    stories: list[Story] = field(default_factory=list)  # new or changed stories
    links: list[Link] = field(default_factory=list)
    skipped: int = 0  # exact duplicates of items already seen
