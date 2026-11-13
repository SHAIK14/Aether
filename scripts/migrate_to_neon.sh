#!/usr/bin/env bash
# One-time copy of the local Docker Postgres into an EMPTY Neon database.
#
#   NEON_URL='postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require' \
#     ./scripts/migrate_to_neon.sh
#
# Use Neon's DIRECT connection string (host without "-pooler"). The URL is read
# from the environment only; it is never written to disk or echoed.
# Local data is not modified: this only reads from aether-postgres.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

: "${NEON_URL:?set NEON_URL to the Neon direct connection string}"
case "$NEON_URL" in
  *-pooler*) echo "ERROR: use the direct (non-pooler) Neon host for restore" >&2; exit 1 ;;
esac

# Client tools must be >= the Neon server version (Neon defaults to PG18).
PSQL=(docker run --rm -i -e NEON_URL "${PG_IMAGE:-postgres:18-alpine}")

echo "==> Checking Neon is reachable and empty"
TABLES="$("${PSQL[@]}" sh -c 'psql "$NEON_URL" -At -c "select count(*) from pg_tables where schemaname = '"'"'public'"'"'"')"
if [ "$TABLES" != "0" ]; then
  echo "ERROR: Neon database already has $TABLES tables in public. Refusing to overwrite." >&2
  exit 1
fi

mkdir -p backups
DUMP="backups/neon-migrate-$(date +%Y%m%d_%H%M%S).dump"
echo "==> Dumping local database to $DUMP"
docker exec aether-postgres pg_dump -U aether -d aether -Fc --no-owner --no-acl > "$DUMP"
echo "    $(du -h "$DUMP" | cut -f1) compressed"

echo "==> Restoring into Neon (takes a few minutes)"
"${PSQL[@]}" sh -c 'pg_restore --no-owner --no-acl --exit-on-error -d "$NEON_URL"' < "$DUMP"

echo "==> Verifying"
"${PSQL[@]}" sh -c 'psql "$NEON_URL" -At -F" | " -c "
  select pg_size_pretty(pg_database_size(current_database()));
  select '"'"'daily_prices latest: '"'"' || max(trading_date) from daily_prices;
  select '"'"'alembic: '"'"' || version_num from alembic_version;"'

echo "==> Done. Local database untouched; dump kept at $DUMP"
