# Contributing to Aether

Thanks for helping out. Bug reports, fixes, docs and small features are all welcome.

## Set up a dev environment

You need Python 3.12, Node.js 22 and Docker (or a local PostgreSQL 16).

```bash
git clone https://github.com/SHAIK14/Aether.git && cd Aether
cp .env.example .env                    # set POSTGRES_PASSWORD and the same password in DATABASE_URL
cp client/.env.example client/.env.local
bash scripts/setup.sh                   # Postgres, venv, migrations, symbol seed
```

The [README](README.md#quick-start) has the full steps, including setup without Docker. Clerk keys are not needed unless you work on admin features.

## Run it

```bash
bash scripts/start-api.sh       # API on http://localhost:8001 (Swagger at /docs)
bash scripts/start-client.sh    # web app on http://localhost:3000
```

To get some prices to work with, from `server/` with the venv active:

```bash
python scripts/ingest_daily_prices.py --source auto --days 14
python scripts/compute_daily_metrics.py
```

## Checks

These are the checks CI runs on every pull request. Run them before you open one.

Backend, from `server/`:

```bash
pytest -q
```

Frontend, from `client/`:

```bash
npm run lint
npm run typecheck
npm run build
```

## Code style

**Backend (Python):**
- Keep to the existing layers: `domain/` (entities, repository protocols), `application/` (services), `infrastructure/` (database, NSE and other sources), `api/` (routes).
  Routes call services. Services don't import FastAPI.
- Use type hints and `from __future__ import annotations`, like the existing modules.
- Schema changes go in a new Alembic migration under `server/alembic/versions/`.
- Add a pytest test for any new calculation or parser in `server/tests/`.

**Frontend (TypeScript):**
- Next.js App Router pages live in `client/app/`, shared components in `client/components/`.
- ESLint and `tsc` must pass. Use Tailwind for styling.

**Data:** use free or official sources only. Don't commit raw data dumps, exports from third-party sites, or anything from `.env`.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Keep each PR to one change. Small PRs get reviewed faster.
3. Write short, plain commit messages that say what changed, e.g. `Add delivery % column to scan`.
4. Make sure the checks above pass.
5. Open the PR against `main` and fill in the template. Add a screenshot if the UI changed.

Starter tasks are listed in [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md).

By contributing you agree that your work is released under the [MIT License](LICENSE).
