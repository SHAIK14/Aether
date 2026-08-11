#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/server/.venv/bin/activate"
cd "$ROOT/server"
exec uvicorn app.main:app --reload --port 8001
