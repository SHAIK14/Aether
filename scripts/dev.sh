#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f "$ROOT/.env" || ! -x "$ROOT/server/.venv/bin/python" ]]; then
  echo "ERROR: Local environment is not set up. Run: bash scripts/setup.sh"
  exit 1
fi

echo "→ Postgres"
docker compose up -d postgres

echo "→ Waiting for postgres..."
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

echo "→ Migrations"
source "$ROOT/server/.venv/bin/activate"
cd "$ROOT/server"
alembic upgrade head

echo "→ Seed universe"
python scripts/seed_universe.py

echo "→ Start API (background)"
uvicorn app.main:app --reload --port 8001 &
API_PID=$!
trap 'kill "$API_PID" 2>/dev/null || true' EXIT INT TERM

cd "$ROOT/client"
if [[ ! -d node_modules ]]; then
  echo "→ Install client deps"
  npm install
fi

echo ""
echo "✓ Aether ready"
echo "  API:    http://localhost:8001/docs"
echo "  Client: http://localhost:3000"
npm run dev
