# Aether

India NSE market intelligence — **sector → industry → stock** explorer.

**Stack:** PostgreSQL 16 · FastAPI · Next.js 15  
**Start here:** [`docs/README.md`](docs/README.md) · **Features:** [`docs/FEATURES.md`](docs/FEATURES.md) · **UI:** [`docs/UI_V3.md`](docs/UI_V3.md) · **Data:** [`docs/DATA.md`](docs/DATA.md)

## What’s working now

| Area | Status |
|------|--------|
| Universe (~2.3k NSE symbols) | ✅ `EQUITY_L.csv` → `symbols` |
| Sector / industry map | ✅ Screener.in export → `symbol_meta` (~2.3k mapped) |
| NSE taxonomy rollup | ✅ Official NSE Indices hierarchy → `config/nse_taxonomy.csv` |
| Explore UI | ✅ Sector → Industry → Stocks (`/` · NSE 22 or Fine 58) |
| Map UI | ✅ Readable taxonomy map (`/map` · donut + lists) |
| EOD prices | ✅ NSE CM-UDiFF + TejHQ → `daily_prices` (not a stub) |
| RS / MA / Pulse / Groups / Scan | ✅ nightly metrics on those prices |
| Breadth / Indices / Earnings / Deals / FII | ✅ see `docs/FEATURES.md` |

**Not using Dhan.** Kite MCP = Cursor only. Paid Connect not required for EOD. Yahoo is never OHLC. Live ticks not built.

## Quick start (macOS)

```bash
cd ~/Documents/Projects/aether
chmod +x scripts/*.sh
cp .env.example .env
# Set POSTGRES_PASSWORD and use the same value in DATABASE_URL.
cp client/.env.example client/.env.local
# Add Clerk keys to client/.env.local; set CLERK_JWKS_URL and
# ADMIN_USER_IDS in .env to enable admin and ingest controls.
bash scripts/setup.sh          # once: Postgres + venv + migrate + seed
```

**Terminal 1 — API (port 8001):**

```bash
bash scripts/start-api.sh
# or: cd server && source .venv/bin/activate && uvicorn app.main:app --reload --port 8001
```

**Terminal 2 — Client:**

```bash
bash scripts/start-client.sh
# or: cd client && npm run dev
```

| Service | URL |
|---------|-----|
| UI | http://localhost:3000 |
| API docs | http://localhost:8001/docs |
| Explore | http://localhost:3000/ |
| Map | http://localhost:3000/map |

## Screens

| Route | Job |
|-------|-----|
| `/` | Dashboard (cockpit) |
| `/industries` `/groups` `/analytics` | Pulse · 6m Groups · Sector structure |
| `/movers` `/breadth` `/indices` | Session names · internals · Nifty tape |
| `/scan` `/stock` `/explore` | Scan · one name · taxonomy drill |
| `/earnings` `/deals` `/flows` | Filings + PPT · bulk/block · FII/DII |

Full list: [`docs/FEATURES.md`](docs/FEATURES.md).

## Classification (the big piece)

Screener exports already match **NSE Indices Industry Classification** (July 2023):

```
Macro (12)
  → NSE Sector (~22)     ← Explore view=nse · Map donut
    → Industry (~58)     ← Screener "sector" · Explore view=screener
      → Basic (~180+)    ← Screener "industry" · stock drill
```

- Symbol assignments: Screener Excel → `scripts/refresh_sectors.py` → `symbol_meta` + `config/sector_map.csv`
- Parent rollup: `config/nse_taxonomy.csv` (see [`config/README.md`](config/README.md))

## Key API

| Endpoint | Notes |
|----------|-------|
| `GET /api/v1/explore/sectors?view=nse\|screener` | Sector list |
| `GET /api/v1/explore/industries?sector=…&view=…` | Query params (handles `/` in names) |
| `GET /api/v1/explore/stocks?sector=…&industry=…&view=…` | Stocks in cell |
| `GET /api/v1/explore/taxonomy` | Full tree for Map |

## Refresh sector map

1. Export from [screener.in/market/](https://www.screener.in/market/) (Stock Scraper & Export)
2. Save `data/raw/screener/sectors.xlsx` + `industries.xlsx`
3. `cd server && source .venv/bin/activate && python scripts/refresh_sectors.py`

## Architecture

```
server/app/
  domain/                 entities + repository Protocols
  application/services/   MarketDataService, SectorMapService, EOD ingest
  infrastructure/
    persistence/          SQLAlchemy
    screener/             xlsx → sector map
    nse/                  taxonomy rollup loader
    kite/                 instruments + historical (needs Connect)
  api/v1/                 REST
client/                   Next.js (desk — see FEATURES.md)
```

Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/SETUP.md`](docs/SETUP.md)

## Later (not missing EOD)

Watchlist · delivery % · Telegram · shareholding · adjusted close · live ticks (Kite paid). See FEATURES “Explicitly later.”

## EOD ingest (NSE primary + Tej backup)

```bash
cd server && source .venv/bin/activate
# Recommended: NSE first, Tej fills gaps
python scripts/ingest_daily_prices.py --source auto --days 14
# Official NSE only
python scripts/ingest_nse_eod.py --from 2026-08-01 --to 2026-08-07
# Tej history backfill
python scripts/ingest_tej_eod.py --from 2025-08-01 --to 2026-08-06
```

NSE: CM-UDiFF Common Bhavcopy Final (archives). Tej: [tejhq/indian-markets](https://huggingface.co/datasets/tejhq/indian-markets).

## Permissions in Cursor

If Agent asks to approve shell/docker — that’s Cursor security, not the app. Enable **Auto-run** in Cursor Settings → Agent to reduce clicks.
