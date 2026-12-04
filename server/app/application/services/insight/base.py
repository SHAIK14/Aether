"""Insight layers: Aether data drawn on the chart (techno-funda, connect the dots).

The chart engine knows nothing about fundamentals. It draws a few generic shapes
(segments, series, markers) that each layer returns as plain JSON:

    {id, title, placement: "overlay" | "pane" | "background",
     segments: [{from, to, color, label, detail}],
     series:   [{key, label, color, kind: line|step|histogram|thread, hidden, format, points}],
     markers:  [{time, position, shape, color, text, detail}],
     summary:  {headline, items: [{label, value, tone}], table: {columns, rows: [{cells, time, symbol}]}}}

Times are UTC seconds of the trading date (the chart's daily bar time). Colours
are tone names the engine maps onto its theme ("up", "down", "warn", ...) or hex.

Each layer is one module that calls register(); delete the module and its import
line in __init__.py and the layer is gone.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import TYPE_CHECKING, Any, Awaitable, Callable

if TYPE_CHECKING:
    from app.application.services.insight.context import InsightContext


def ts(d: date) -> int:
    """Trading date → the chart's daily bar time (UTC midnight seconds)."""
    return int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp())


def pct(v: float | None, digits: int = 1) -> str:
    return "—" if v is None else f"{v:+.{digits}f}%"


def cr(v: float | None) -> str:
    if v is None:
        return "—"
    return f"₹{v:,.0f} cr" if abs(v) >= 100 else f"₹{v:,.1f} cr"


def growth(now: float | None, before: float | None) -> float | None:
    """YoY growth in %, only against a positive base (a loss base has no meaningful %)."""
    if now is None or before is None or before <= 0:
        return None
    return (now / before - 1) * 100


def tone(v: float | None) -> str | None:
    if v is None:
        return None
    return "up" if v > 0 else "down" if v < 0 else None


@dataclass(frozen=True, slots=True)
class LayerInfo:
    id: str
    name: str
    group: str  # "Techno-funda" | "Connect the dots"
    description: str


Builder = Callable[["InsightContext"], Awaitable[dict[str, Any] | None]]

_LAYERS: dict[str, tuple[LayerInfo, Builder]] = {}


def register(info: LayerInfo) -> Callable[[Builder], Builder]:
    def wrap(fn: Builder) -> Builder:
        _LAYERS[info.id] = (info, fn)
        return fn

    return wrap


MENU_ORDER = ["patterns", "rsdots", "earnings", "reactions", "valuation", "ownership", "confluence", "cash", "moves", "story", "peers", "fno", "options", "news"]


def layer_infos() -> list[LayerInfo]:
    rank = {k: i for i, k in enumerate(MENU_ORDER)}
    return sorted((info for info, _ in _LAYERS.values()), key=lambda i: rank.get(i.id, len(rank)))


def layer_builder(layer_id: str) -> Builder | None:
    entry = _LAYERS.get(layer_id)
    return entry[1] if entry else None


def empty(info_id: str, title: str, note: str) -> dict[str, Any]:
    """A layer with nothing to draw, but a reason the panel can show."""
    return {"id": info_id, "title": title, "placement": "overlay", "note": note}
