# Aether

Open-source market intelligence for Indian equities (NSE): sector map, EOD analytics, FastAPI + Next.js.

## Why this exists

Most open-source market tools are built for US markets. Indian traders and developers mostly get closed platforms or paid broker APIs.
Aether is self-hostable and runs on free, official data: NSE archives (bhavcopy, indices, deals, filings) and the public
[tejhq/indian-markets](https://huggingface.co/datasets/tejhq/indian-markets) Hugging Face dataset.

## Features

- **Universe:** about 2.3k NSE equity symbols, seeded from NSE's `EQUITY_L.csv`.
- **Sector map:** symbol → industry → NSE sector → macro sector, following the NSE Indices Industry Classification.
- **Explore and Map:** drill from sector to industry to stocks, or view the whole taxonomy at once.
- **EOD prices:** NSE CM-UDiFF bhavcopy as the primary source, with the Tej dataset filling gaps and backfilling history.
- **Nightly metrics:** relative strength, moving averages, industry pulse, rotation groups, sector rotation quadrants.
- **Breadth and indices:** advance/decline, new highs/lows, % above moving averages, NSE index tape and members.
- **Scan:** filter the universe with a clause-based scanner, with an optional Shariah filter.
- **Earnings, deals, flows:** NSE results and filings calendar, bulk/block deals, FII/DII cash flows, delivery data.
- **Stock page:** price history, RS line, quarterly snapshot, peers, event timeline, signal history.
- **Track record:** how past signals played out afterwards.
- **Chart workspace (`/chart`):** multi-chart layouts, indicators, drawings, a watchlist, insight layers (fundamentals, filings),
  and AetherScript, a small formula language for scans, backtests and alerts.
- **Price alerts:** checked on the server after EOD and while live prices stream, delivered as web push notifications.
- **Options:** end-of-day option chains and history from the NSE F&O bhavcopy.
- **News (`/news`):** NSE filings and headlines grouped into stories, classified, and linked to symbols, with an events calendar.
- **Live prices (optional, admin only):** an Angel One SmartAPI adapter streams ticks to the chart workspace. Not stored.
- **Scheduler:** an in-process job runner that ingests EOD data after market close and polls NSE filings during the day.
- **MCP server:** read-only market data tools for AI agents at `/mcp`, authenticated with API keys.

## Quick start

Works on macOS and Linux.

**Prerequisites**

- Python 3.12
- Node.js 22 and npm
- Docker with Compose, which runs PostgreSQL 16. A local PostgreSQL 16 also works; see [Without Docker](#without-docker).

**1. Clone and configure**

```bash
git clone https://github.com/SHAIK14/Aether.git && cd Aether
cp .env.example .env
cp client/.env.example client/.env.local
```

Generate a database password and put it in **both** `POSTGRES_PASSWORD` and `DATABASE_URL` (replace `CHANGE_ME`) in `.env`:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(24))"
```

**2. Set up the database and backend (once)**

```bash
bash scripts/setup.sh
```

This starts Postgres in Docker, creates `server/.venv`, installs Python dependencies, runs migrations and seeds the symbol universe.

**3. Run**

Terminal 1, the API on port 8001:

```bash
bash scripts/start-api.sh
```

Terminal 2, the web app on port 3000:

```bash
bash scripts/start-client.sh
```

| Service | URL |
|---------|-----|
| Web app | http://localhost:3000 |
| API docs (Swagger) | http://localhost:8001/docs |

A fresh install has symbols but no prices. Load some with the [EOD ingest](#eod-prices) step below.

### Without Docker

Create a PostgreSQL 16 database and user called `aether`, set `DATABASE_URL` in `.env` to match, then:

```bash
cd server
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python scripts/seed_universe.py
uvicorn app.main:app --reload --port 8001
```

In another terminal: `cd client && npm install && npm run dev`.

## Configuration

### Backend: `.env` (repo root)

| Variable | Meaning |
|----------|---------|
| `POSTGRES_PASSWORD` | Password for the Docker Postgres container. Must match the one in `DATABASE_URL`. |
| `DATABASE_URL` | Async SQLAlchemy URL, e.g. `postgresql+asyncpg://aether:<password>@localhost:5432/aether`. |
| `API_HOST` | Interface the API binds to. |
| `API_PORT` | API port (default `8001`). |
| `CORS_ORIGINS` | Comma-separated origins allowed to call the API (the web app URL). |
| `LOG_LEVEL` | Python log level, e.g. `INFO`. |
| `ENVIRONMENT` | `development` or `production`. |
| `KITE_API_KEY` | Optional. Zerodha Kite Connect key. Not needed for EOD data. |
| `KITE_ACCESS_TOKEN` | Optional. Daily Kite Connect access token. |
| `SCHEDULER_ENABLED` | `true` runs ingest jobs inside the API process. `false` means you run the scripts yourself. |
| `SCHEDULER_EOD_AFTER` | IST time (HH:MM) after which the EOD job runs on weekdays. |
| `SCHEDULER_NSE_INTERVAL_MINUTES` | How often the scheduler polls NSE filings during the day. |
| `REDIS_URL` | Optional `redis://` or `rediss://` URL. Empty disables rate limiting and the response cache. |
| `RATE_LIMIT_PER_MINUTE` | Per-client request limit when Redis is set. |
| `CLERK_JWKS_URL` | Optional. Clerk JWKS URL used to verify admin sessions. |
| `ADMIN_USER_IDS` | Comma-separated Clerk user IDs allowed to use admin and ingest endpoints. Empty means no admins. |
| `NEWS_ENGINE_ENABLED` | `true` runs the news engine jobs inside the API process. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Optional. Web push keys for alerts; generate with `python server/scripts/generate_vapid_keys.py`. Empty turns push off. |
| `VAPID_SUBJECT` | Contact URI sent with web push, e.g. `mailto:you@example.com`. |
| `ANGEL_API_KEY` / `ANGEL_CLIENT_ID` / `ANGEL_PIN` / `ANGEL_TOTP_SECRET` | Optional. Angel One SmartAPI login for live prices. Empty turns live prices off. |

### Frontend: `client/.env.local`

| Variable | Meaning |
|----------|---------|
| `NEXT_PUBLIC_API_URL` | Base URL of the API, e.g. `http://localhost:8001`. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Optional. Clerk publishable key. |
| `CLERK_SECRET_KEY` | Optional. Clerk secret key. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Sign-in route (default `/sign-in`). |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Sign-up route (default `/sign-up`). |

**Clerk is only needed for sign-in features:** the `/admin` pages, ingest endpoints, API key management, live prices,
and per-user data (saved chart workspace, alerts, push, news digest). All market pages are public. Without `CLERK_JWKS_URL` the admin endpoints return 503. You can still load data with the
command-line scripts below. Leave the Clerk keys empty for local development and `@clerk/nextjs` runs in its keyless development mode.

## Data sources

| Data | Source |
|------|--------|
| Symbol universe | NSE `EQUITY_L.csv` (in `data/raw/`) |
| Daily OHLCV | NSE CM-UDiFF Common Bhavcopy (archives). Backup and history: [tejhq/indian-markets](https://huggingface.co/datasets/tejhq/indian-markets) |
| Indices, delivery, bulk/block deals, FII/DII, results and filings | NSE public archives and endpoints |
| Sector and industry per symbol | Your own Screener.in export (see below) |
| Sector hierarchy | NSE Indices Industry Classification, curated in `config/nse_taxonomy.csv` |
| Market cap and fundamentals | Yahoo Finance via `yfinance` |
| Live prices | Optional: Angel One SmartAPI (free plan), admin only, not stored |
| Kite Connect | Optional, not used for EOD data |

Without Angel One credentials everything is end of day or polled filings.

### EOD prices

From `server/` with the venv active:

```bash
# Recommended: NSE first, Tej fills any missing days
python scripts/ingest_daily_prices.py --source auto --days 14

# Official NSE only, for a date range
python scripts/ingest_nse_eod.py --from 2026-08-01 --to 2026-08-07

# Backfill history from the Tej dataset
python scripts/ingest_tej_eod.py --from 2025-08-01 --to 2026-08-06

# Recompute the nightly metrics (RS, MAs, breadth) on the loaded prices
python scripts/compute_daily_metrics.py
```

With `SCHEDULER_ENABLED=true` the API does this on its own every weekday after `SCHEDULER_EOD_AFTER`.

### Sector map

Screener.in exports can't be redistributed, so the raw `.xlsx` files are not in the repo. `config/sector_map.csv` holds the
generated mapping. To refresh it with your own export:

1. Export the sector and industry lists from [screener.in/market](https://www.screener.in/market/).
2. Save them as `data/raw/screener/sectors.xlsx` and `data/raw/screener/industries.xlsx`.
3. From `server/`: `python scripts/refresh_sectors.py`

This updates the database and rewrites `config/sector_map.csv`. More detail is in [`config/README.md`](config/README.md).

## Architecture

```
server/                   FastAPI backend (Python 3.12)
  app/
    domain/               entities + repository protocols
    application/          services (market data, sector map, ingest, scanner) + scheduler
    infrastructure/
      persistence/        SQLAlchemy models and repositories
      nse/                NSE archives, filings, taxonomy loader
      screener/           xlsx → sector map
      kite/               optional Kite Connect client
    api/v1/               REST routes
    mcp_server.py         MCP server mounted at /mcp
  alembic/                database migrations
  scripts/                ingest and maintenance scripts
  tests/                  pytest
client/                   Next.js 15 web app (React 19, Tailwind 4, lightweight-charts)
config/                   sector map, NSE taxonomy, Shariah screen, other curated CSVs
data/raw/                 NSE symbol lists; local ingest dumps (gitignored)
scripts/                  setup and start scripts
```

## API

Full interactive docs are at http://localhost:8001/docs. Main endpoint groups, all under `/api/v1`:

| Endpoint | Notes |
|----------|-------|
| `GET /explore/sectors?view=nse\|screener` | Sector list |
| `GET /explore/industries?sector=…&view=…` | Industries in a sector (query params handle `/` in names) |
| `GET /explore/stocks?sector=…&industry=…&view=…` | Stocks in an industry |
| `GET /explore/taxonomy` | Full tree for the Map page |
| `GET /stocks/{symbol}` | Stock dossier. Also `/price-history`, `/rs-line`, `/peers`, `/timeline` |
| `GET /movers`, `GET /indices`, `GET /screener` | Session movers, index tape, scanner |
| `GET /analytics/...` | Breadth, sector rotation, group rank, structure, signal studies |
| `GET /earnings/calendar`, `GET /deals`, `GET /flows` | Results, bulk/block deals, FII/DII |
| `GET /options/{symbol}/chain` | EOD option chain |
| `GET /news/feed`, `GET /news/calendar` | News stories and events |
| `GET /insight/{symbol}`, `POST /script/scan` | Chart insight layers, AetherScript scans |
| `WS /live/ws` | Admin only. Live ticks for the chart workspace |
| `POST /.../ingest` | Admin only. Trigger an ingest job |

## Roadmap

- Telegram alerts
- More broker adapters for live prices (only Angel One today)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Small starter tasks are listed in [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md).

## License

[MIT](LICENSE)

## Disclaimer

For research and education only. Not investment advice.
