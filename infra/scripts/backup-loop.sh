#!/bin/sh
# Runs inside the `backup` container: one pg_dump right away, then every 24 hours.
# Dumps older than BACKUP_KEEP_DAYS are deleted.
set -eu

KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

while true; do
    file="/backups/calories-$(date -u +%Y%m%d-%H%M%S).dump"
    if pg_dump --format=custom --file="$file.partial" && mv "$file.partial" "$file"; then
        echo "$(date -u +%FT%TZ) backup ok: $file ($(du -h "$file" | cut -f1))"
    else
        echo "$(date -u +%FT%TZ) backup FAILED" >&2
        rm -f "$file.partial"
    fi
    find /backups -name 'calories-*.dump' -mtime "+$KEEP_DAYS" -print -delete
    sleep 86400
done
