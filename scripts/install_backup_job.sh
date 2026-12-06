#!/usr/bin/env bash
# One-time: run the database backup every night at 21:45 and refresh the disk/backup
# status every two hours, with macOS launchd (survives restarts; no cron needed).
#   ./scripts/install_backup_job.sh            install or update
#   ./scripts/install_backup_job.sh --remove   uninstall
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
mkdir -p "$AGENTS" "$ROOT/backups"

for name in backup status; do
  launchctl bootout "gui/$(id -u)/com.aether.$name" 2>/dev/null || true
  rm -f "$AGENTS/com.aether.$name.plist"
done
if [ "${1:-}" = "--remove" ]; then
  echo "Removed the Aether backup jobs."
  exit 0
fi

cat > "$AGENTS/com.aether.backup.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.aether.backup</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/scripts/backup_db.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>21</integer><key>Minute</key><integer>45</integer></dict>
  <key>StandardOutPath</key><string>$ROOT/backups/backup.log</string>
  <key>StandardErrorPath</key><string>$ROOT/backups/backup.log</string>
</dict></plist>
PLIST

cat > "$AGENTS/com.aether.status.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.aether.status</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/scripts/backup_db.sh</string><string>--status-only</string></array>
  <key>StartInterval</key><integer>7200</integer>
  <key>RunAtLoad</key><true/>
</dict></plist>
PLIST

for name in backup status; do
  launchctl bootstrap "gui/$(id -u)" "$AGENTS/com.aether.$name.plist"
done
echo "Installed: backup every night at 21:45 (keeps 5 in $ROOT/backups), status every 2 hours."
