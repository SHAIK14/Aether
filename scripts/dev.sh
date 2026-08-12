#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."

echo "→ Postgres"
docker compose up -d postgres

echo "→ Waiting for postgres..."
sleep 3

echo "→ Migrations"
cd server
pip install -q -r requirements.txt
alembic upgrade head

echo "→ Seed universe"
python scripts/seed_universe.py

echo "→ Start API (background)"
uvicorn app.main:app --reload --port 8001 &
API_PID=$!

cd ../client
echo "→ Install client deps"
npm install

echo ""
echo "✓ Aether ready"
echo "  API:    http://localhost:8001/docs"
echo "  Client: npm run dev (in client/)"
echo "  API PID: $API_PID"
