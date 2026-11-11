#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f "$ROOT/.env" ]]; then
  cp "$ROOT/.env.example" "$ROOT/.env"
  echo "Created .env from .env.example."
  echo "Set POSTGRES_PASSWORD and replace CHANGE_ME in DATABASE_URL, then rerun setup."
  exit 1
fi
if ! grep -Eq '^POSTGRES_PASSWORD=.+$' "$ROOT/.env" || grep -Eq '^DATABASE_URL=.*CHANGE_ME' "$ROOT/.env"; then
  echo "ERROR: Set POSTGRES_PASSWORD and the matching password in DATABASE_URL inside .env."
  exit 1
fi
if [[ ! -f "$ROOT/client/.env.local" ]]; then
  cp "$ROOT/client/.env.example" "$ROOT/client/.env.local"
  echo "Created client/.env.local. Add Clerk keys there to enable sign-in and admin controls."
fi

echo "==> Postgres"
docker compose up -d postgres
echo "    waiting for postgres..."
ready=false
for i in {1..30}; do
  if docker compose exec -T postgres pg_isready -U aether -d aether >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "ERROR: Postgres did not become ready within 30 seconds."
  exit 1
fi

echo "==> Python venv"
if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 not found. Install: brew install python@3.12"
  exit 1
fi
python3 -m venv "$ROOT/server/.venv"
source "$ROOT/server/.venv/bin/activate"
pip install --upgrade pip
pip install -r "$ROOT/server/requirements.txt"

echo "==> Migrations + seed"
cd "$ROOT/server"
alembic upgrade head
python scripts/seed_universe.py

if [[ -f "$ROOT/data/raw/screener/sectors.xlsx" && -f "$ROOT/data/raw/screener/industries.xlsx" ]]; then
  echo "==> Sector map (Screener)"
  python scripts/refresh_sectors.py
fi

echo ""
echo "==> Ready. Start API in this terminal:"
echo "    bash scripts/start-api.sh          # :8001"
echo ""
echo "==> Then in a NEW terminal, start client:"
echo "    cd $ROOT/client && npm install && npm run dev"
