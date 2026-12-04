"""The template Writer plug: one readable line per event, from its type and facts.
An AI writer can replace it later (AI_AGENTS.md §8) without touching the core."""

from __future__ import annotations

from news_engine import taxonomy
from news_engine.model import Event
from news_engine.plugs import Entity


def money(v: float | None) -> str:
    if v is None:
        return ""
    if v >= 100:
        return f"₹{v:,.0f} Cr"
    if v >= 1:
        return f"₹{v:,.1f} Cr"
    return f"₹{v * 100:,.0f} lakh"


def fx(f: dict | None) -> str:
    if not f:
        return ""
    v = f["value"]
    return f"{f['currency']} {v / 1e6:,.1f} mn" if v >= 1e6 else f"{f['currency']} {v:,.0f}"


class TemplateWriter:
    def line(self, event: Event, entity: Entity | None) -> str:
        t = taxonomy.get(event.type)
        f = event.facts
        who = entity.symbol if entity else ("Market" if event.entity == "market" else event.entity.removeprefix("sector:"))
        bits: list[str] = []
        amount = money(f.get("amount_cr")) or fx(f.get("amount_fx"))
        if event.type in ("order_win", "order_cancel"):
            bits.append(t.label + (f" {amount}" if amount else ""))
            if f.get("party"):
                bits[-1] += f" from {f['party']}"
            if f.get("duration"):
                bits.append(f"over {f['duration']}")
        elif event.type.startswith("rating"):
            label = t.label
            if f.get("rating_from") and f.get("rating_to"):
                label += f" {f['rating_from']} → {f['rating_to']}"
            elif f.get("rating"):
                label += f" {f['rating']}"
            if f.get("agency"):
                label += f" ({f['agency']})"
            if f.get("outlook"):
                label += f", {f['outlook']} outlook"
            bits.append(label)
        elif event.type in ("promoter_buy", "promoter_sell", "insider_buy", "insider_sell", "bulk_block"):
            label = t.label
            if f.get("party"):
                label = f"{f['party']} " + ("bought" if event.direction > 0 or f.get("side") == "buy" else "sold" if event.direction < 0 or f.get("side") == "sell" else "traded")
                if event.type == "bulk_block" and f.get("deal_kind"):
                    label += f" ({f['deal_kind']} deal)"
            bits.append(label + (f" {amount}" if amount else ""))
            if f.get("count", 1) > 1:
                bits.append(f"{f['count']} filings")
            if f.get("stake_after_pct") is not None:
                bits.append(f"holding now {f['stake_after_pct']:.2f}%")
        elif event.type == "dividend":
            label = t.label
            if f.get("kind"):
                label = f"{f['kind'].title()} dividend"
            if f.get("dps") is not None:
                label += f" ₹{f['dps']:g}/share"
            elif f.get("dividend_pct") is not None:
                label += f" {f['dividend_pct']:g}%"
            bits.append(label)
        elif event.type == "bonus_split":
            bits.append(("Bonus" if f.get("kind") == "bonus" else "Split" if f.get("kind") == "split" else t.label) + (f" {f['ratio']}" if f.get("ratio") else ""))
        elif event.type == "fund_raise":
            bits.append(t.label + (f" via {f['instrument']}" if f.get("instrument") else "") + (f" {amount}" if amount else ""))
        elif event.type in ("results_date", "board_meeting") and f.get("meeting_date"):
            bits.append(f"{t.label}: {f['meeting_date']}")
        elif event.type in ("index_change", "lockin_expiry", "surveillance") and event.title:
            t_ = event.title
            for lead in (f"{who}: ", f"{who} "):
                if t_.startswith(lead):
                    t_ = t_[len(lead):]
            bits.append(t_[:1].upper() + t_[1:])
        elif event.type == "results" and f.get("note"):
            bits.append(f"Results: {f['note']}")
        else:
            bits.append(t.label + (f" {amount}" if amount else ""))
        if event.size_pct is not None and event.size_tier:
            base = "yearly sales" if event.size_base == "sales" else "market cap"
            bits.append(f"{event.size_pct:.1f}% of {base} ({event.size_tier})")
        if not event.confirmed:
            bits.append("unconfirmed, news only")
        head = f"{who} · " + " · ".join(b for b in bits if b)
        title = (event.title or "").strip()
        if title and event.type in ("other", "news", "sector_news", "policy", "launch", "partnership", "approval", "capacity", "disruption", "guidance", "business_update", "court_order", "litigation", "sebi_order", "acquisition", "divestment", "merger"):
            head += f": {title[:160]}"
        return head
