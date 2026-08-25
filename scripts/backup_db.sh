#!/usr/bin/env bash
# Daily Postgres backup: pg_dump -> gzip -> local rotation (+ optional S3-compatible upload).
#
# Cron (VM, every day 03:00 IST = 21:30 UTC):
#   30 21 * * * cd /path/to/aether && ./scripts/backup_db.sh >> /var/log/aether-backup.log 2>&1
#
# Optional offsite upload (Oracle Object Storage, S3, R2, etc. — anything with an
# S3-compatible endpoint): set these in .env and install the `aws` CLI.
#   BACKUP_S3_BUCKET=my-bucket
#   BACKUP_S3_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com
#   AWS_ACCESS_KEY_ID=...
#   AWS_SECRET_ACCESS_KEY=...
# Without those set, this still gives you off-container local retention, which
# already survives a container crash/recreate — just not a full VM/disk loss.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# shellcheck disable=SC1091
[ -f .env ] && set -a && source .env && set +a

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date +%Y%m%d_%H%M%S)"
FILE="$BACKUP_DIR/aether_${STAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "==> Dumping aether database ($STAMP)"
docker compose exec -T postgres pg_dump -U aether -d aether | gzip > "$FILE"

SIZE="$(du -h "$FILE" | cut -f1)"
echo "==> Wrote $FILE ($SIZE)"

if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  if command -v aws >/dev/null 2>&1; then
    echo "==> Uploading to s3://$BACKUP_S3_BUCKET/"
    aws s3 cp "$FILE" "s3://$BACKUP_S3_BUCKET/$(basename "$FILE")" \
      ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"}
  else
    echo "WARN: BACKUP_S3_BUCKET set but 'aws' CLI not found — skipping offsite upload"
  fi
fi

echo "==> Pruning local backups older than ${KEEP_DAYS}d"
find "$BACKUP_DIR" -name "aether_*.sql.gz" -mtime "+${KEEP_DAYS}" -print -delete

echo "==> Done"
