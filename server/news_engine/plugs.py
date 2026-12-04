"""The plugs. The core depends only on these small interfaces; Aether (or anyone)
supplies the implementations. See docs/NEWS_ENGINE.md §6."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Protocol, runtime_checkable

from news_engine.model import Batch, Event, Item, RawItem, Story


@dataclass(frozen=True, slots=True)
class Entity:
    id: str
    symbol: str
    name: str
    sector: str | None = None
    industry: str | None = None
    mcap_cr: float | None = None
    sales_cr: float | None = None  # trailing yearly sales

    @property
    def cap_band(self) -> str:
        m = self.mcap_cr
        if m is None:
            return "unknown"
        return "large" if m >= 20000 else "mid" if m >= 5000 else "small" if m >= 500 else "micro"


@runtime_checkable
class Source(Protocol):
    """One place news comes from. `poll` returns new items since the last call;
    it may return items seen before (the pipeline drops exact repeats)."""

    name: str
    family: str
    trust: str
    interval_s: int  # normal poll interval
    fast_interval_s: int  # during market hours

    def poll(self, since: datetime | None) -> list[RawItem]: ...


class EntityResolver(Protocol):
    def by_hint(self, hints: dict[str, Any]) -> str | None:
        """Entity id from a filing's own identifiers (symbol, ISIN, BSE code)."""

    def resolve(self, text: str) -> list[tuple[str, int]]:
        """Entities named in free text, with relevance 0-100 (100 = the subject)."""

    def sectors(self, text: str) -> list[str]:
        """Sectors a headline is about when it names no company."""

    def get(self, entity_id: str) -> Entity | None: ...


class PriceProvider(Protocol):
    def sessions(self) -> list[date]:
        """All trading dates, ascending."""

    def closes(self, entity_id: str) -> dict[date, tuple[float, float, float]]:
        """{date: (open, close, volume)} adjusted for splits and bonuses."""

    def market(self) -> dict[date, float]:
        """Market index closes."""

    def sector(self, name: str | None) -> dict[date, float]:
        """Sector index closes; empty when unknown."""


class Store(Protocol):
    def seen_hashes(self, hashes: list[str]) -> set[str]: ...

    def recent_stories(self, entities: list[str], since: datetime) -> list[Story]: ...

    def save(self, batch: Batch) -> None: ...


class Notifier(Protocol):
    def send(self, user: str, alert: dict[str, Any]) -> None: ...


class Writer(Protocol):
    def line(self, event: Event, entity: Entity | None) -> str: ...


class Classifier(Protocol):
    def classify(self, item: Item) -> tuple[str, str, int | None]:
        """(event type, rule fired, direction override or None)."""


class Clock(Protocol):
    def now(self) -> datetime: ...

    def is_session(self, d: date) -> bool: ...
