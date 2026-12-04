"""Size and priority (docs/NEWS_ENGINE.md §8 step 7). The priority is a simple sum
whose parts are stored and shown, so it is never an opaque number."""

from __future__ import annotations

from news_engine import taxonomy
from news_engine.model import PRIMARY, SECONDARY, Event
from news_engine.plugs import Entity

# Share of yearly sales (orders, capacity, guidance) or of market cap (deals, raises).
SALES_TIERS = (2.0, 10.0)  # < 2% small, 2-10% medium, >= 10% large
MCAP_TIERS = (1.0, 5.0)
SIZE_POINTS = {"tiny": -20, "small": -5, "medium": 10, "large": 22}
TINY_SHARE = 0.2  # below a fifth of the "small" line is tiny (e.g. under 0.2% of market cap)
UNKNOWN_SIZE = 4  # a stated amount we can't compare still beats none at all


def size(event: Event, entity: Entity | None) -> None:
    t = taxonomy.get(event.type)
    amount = event.facts.get("amount_cr")
    if t.size_base is None or amount is None or entity is None:
        return
    base = entity.sales_cr if t.size_base == "sales" else entity.mcap_cr
    if not base or base <= 0:
        return
    pct = amount / base * 100
    lo, hi = SALES_TIERS if t.size_base == "sales" else MCAP_TIERS
    event.size_pct = round(pct, 2)
    event.size_base = t.size_base
    event.size_tier = "large" if pct >= hi else "medium" if pct >= lo else "small" if pct >= lo * TINY_SHARE else "tiny"


def priority(event: Event, *, repeat: bool = False) -> None:
    t = taxonomy.get(event.type)
    parts: dict[str, int] = {"base": t.base}
    if event.size_tier:
        parts["size"] = SIZE_POINTS[event.size_tier]
    elif event.facts.get("amount_cr") is not None:
        parts["size"] = UNKNOWN_SIZE
    if event.trust == PRIMARY:
        parts["trust"] = 5
    elif event.trust == SECONDARY and not event.confirmed:
        parts["trust"] = -8
    else:
        parts["trust"] = -12
    if event.relevance < 100:
        parts["relevance"] = -round((100 - event.relevance) / 4)
    if t.direction == 0 and event.direction != 0 and t.base >= 20:
        parts["direction"] = 5  # a rating or court outcome that has a clear side
    if repeat:
        parts["repeat"] = -30
    event.score = parts
    event.priority = max(0, min(100, sum(parts.values())))
