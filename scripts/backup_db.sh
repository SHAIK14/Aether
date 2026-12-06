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
#
# Status for the dashboard: every run writes config/host_status.json (last backup and
# free disk space), which the API's data-health check reads. `--status-only` just
# refreshes that file (the launchd job runs it every two hours).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"

write_status() {
  local last="" bytes=0
  last="$(ls -t "${BACKUP_DIR:-$ROOT/backups}"/aether_*.dump 2>/dev/null | head -1 || true)"
  [ -n "$last" ] && bytes="$(stat -f %z "$last" 2>/dev/null || stat -c %s "$last")"
  local free_kb pct
  free_kb="$(df -k "$ROOT" | awk 'NR==2 {print $4}')"
  pct="$(df -k "$ROOT" | awk 'NR==2 {gsub("%","",$5); print $5}')"
  local at=""
  [ -n "$last" ] && at="$(date -r "$last" -u +%Y-%m-%dT%H:%M:%SZ)"
  mkdir -p "$ROOT/config"
  printf '{"checked_at":"%s","backup_at":"%s","backup_file":"%s","backup_bytes":%s,"disk_free_gb":%s,"disk_used_pct":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$at" "$(basename "${last:-}")" "${bytes:-0}" \
    "$(awk -v k="$free_kb" 'BEGIN {printf "%.1f", k/1048576}')" "${pct:-0}" > "$ROOT/config/host_status.json"
}

if [ "${1:-}" = "--status-only" ]; then
  write_status
  exit 0
fi

# shellcheck disable=SC1091
[ -f .env ] && set -a && source .env && set +a

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP="${BACKUP_KEEP:-5}"
STAMP="$(date +%Y%m%d_%H%M%S)"
FILE="$BACKUP_DIR/aether_${STAMP}.dump"

mkdir -p "$BACKUP_DIR"

echo "==> Dumping aether database ($STAMP)"
# Custom format: compressed, and pg_restore can bring back one table at a time.
# Plain `docker exec` streams far faster than `docker compose exec` (42 s vs ~50 min).
PG="$(docker compose ps -q postgres)"
docker exec "$PG" pg_dump -U aether -d aether -Fc -Z 6 > "$FILE.part"
docker exec -i "$PG" pg_restore -l < "$FILE.part" > /dev/null  # it reads back
mv "$FILE.part" "$FILE"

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

echo "==> Keeping the newest ${KEEP} backups"
ls -t "$BACKUP_DIR"/aether_*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f -- "$old"; echo "removed $old"; done
write_status

echo "==> Done"
