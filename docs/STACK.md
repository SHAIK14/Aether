# Tech Stack (decided — not scaffolded yet)

## Backend: **FastAPI**

- Python — fits Kite ingest jobs, pandas, TradingView screener export
- Async endpoints for movers / industry / sector screens
- SQLite for v1 (`data/meridian.db`), Postgres later if needed
- Daily cron: pull EOD via Kite → DB → recompute aggregates

```
server/
  app/
    main.py
    api/          # /movers, /industry, /sectors
    db/
    jobs/         # daily ingest, weekly sector refresh
  requirements.txt
```

## Frontend: **Next.js** (recommended over plain React)

Use **Next.js 15+ App Router**, not a bare Create React App.

| Why Next over React-only |
|--------------------------|
| File-based routing for 3 screens + future pages |
| Fast initial load for data tables |
| Easy env for `NEXT_PUBLIC_API_URL` → FastAPI |
| Server Components optional for static shell |

Plain React (Vite) works if you prefer — same API contract.

```
client/
  app/
    page.tsx           # dashboard / movers
    industry/page.tsx
    sectors/page.tsx
  components/
  lib/api.ts           # fetch from FastAPI
  package.json
```

## Dev layout

```
meridian/
├── server/     # FastAPI  → http://localhost:8000
├── client/     # Next.js  → http://localhost:3000
├── data/
├── config/
└── docs/
```

## API shape (v1)

| Endpoint | Screen |
|----------|--------|
| `GET /api/movers?limit=50` | Top gainers / losers |
| `GET /api/industry?threshold=5` | Industry movers |
| `GET /api/sectors` | Sector trend heat |

CORS: allow `localhost:3000` from FastAPI.

## Data flow

```
Kite MCP (daily) → ingest job → SQLite
TradingView export (weekly) → symbol_meta
FastAPI reads DB → JSON → Next.js tables/charts
```

No code until you say **build**.
