# Good first issues

Small, self-contained tasks for new contributors. Each one can be done without knowing the whole codebase.

## 1. Watchlist (client only)

Let users star a stock and see their starred stocks in one place. No backend needed for a first version.

- Add a star button on the stock page (`client/app/stock/[symbol]/page.tsx`).
- Save starred symbols in `localStorage`.
- Add a `/watchlist` page that lists them, using the existing `GET /api/v1/stocks/{symbol}` endpoint for last price and change.

## 2. Make `scripts/setup.sh` friendlier on Linux

When `python3` is missing, `setup.sh` only suggests `brew install python@3.12`, which is macOS only.

- Print an install hint that fits the OS (`brew` on macOS, `apt`/`dnf` on Linux).
- Check for Python 3.12+ and Node 22+, and stop early with a clear message if either is too old.
- Check that `docker compose` is available before calling it.

## 3. Tests for the NSE taxonomy loader

`server/app/infrastructure/nse/taxonomy.py` loads `config/nse_taxonomy.csv`, which drives Explore and Map, but it has no tests.

- Add `server/tests/test_taxonomy.py`.
- Cover loading the real CSV, the macro → sector → industry → basic industry rollup, and a lookup that misses.

## 4. Add a Python linter to CI

The frontend runs ESLint in CI, but the backend has no linter.

- Add `ruff` to the backend job in `.github/workflows/ci.yml`, with a small config in `server/` (e.g. `ruff.toml`).
- Start with a minimal rule set and fix or ignore whatever it flags so CI stays green.

## 5. Telegram alert when the nightly EOD job finishes

The scheduler in `server/app/application/scheduler.py` runs the EOD ingest every weekday evening.

- Add optional `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` settings in `server/app/core/config.py` and `.env.example`.
- When both are set, send a short message after the EOD job finishes or fails (date, rows ingested, status).
- Do nothing when they are empty.
