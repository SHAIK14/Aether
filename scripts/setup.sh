#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> Postgres"
docker compose up -d postgres
echo "    waiting for postgres..."
for i in {1..30}; do
  if docker compose exec -T postgres pg_isready -U aether -d aether >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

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
