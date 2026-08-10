# Meridian

India market intelligence platform — EOD movers, industry heat, sector trend. Built to grow into earnings, news, alerts, and more.

**Status:** Setup phase only. No application code yet.

## Pick a name?

This folder is `meridian` (recommended). Rename anytime if you prefer:

| Name | Vibe |
|------|------|
| **Meridian** | Market true-north — sectors + leaders |
| **Aether** | Breadth / atmosphere / heat |
| **Nexus** | Hub for prices, sectors, later news |
| **Vantage** | High-ground view of NSE |
| **Stratum** | Layers: universe → sector → stock |
| **Forge** | Raw data → signals |
| **Praxis** | Actionable market intelligence |

## What we're building (v1)

1. Top movers / losers (day)
2. Industry movers with custom % threshold (5%, 10%, …)
3. Sector trend (which sector is hot / cold)

## Data stack (decided)

| Layer | Source | Sync |
|-------|--------|------|
| Stock universe | `EQUITY_L.csv` + Dhan instrument master | Weekly |
| Sector / industry | TradingView screener (India) | Weekly |
| Prices (EOD) | **Kite MCP** (primary) or Dhan Data API (₹499/mo) | Daily after close |
| Storage | SQLite (later Postgres) | Daily job |

## Setup checklist

- [ ] Complete **Kite login** (link in chat / `docs/MCP.md`)
- [ ] Complete **Dhan login** (link in chat / `docs/MCP.md`)
- [ ] Confirm Kite: `get_profile` works
- [ ] Confirm Dhan Data plan OR use Kite for OHLC only
- [ ] Copy `EQUITY_L.csv` → `data/raw/`
- [ ] Open this folder in Cursor as workspace

See `docs/SETUP.md`, `docs/MCP.md`, and `docs/STACK.md` for details.

## Stack (when we build)

- **Backend:** FastAPI + SQLite
- **Frontend:** Next.js (App Router)
