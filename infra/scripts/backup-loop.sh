#!/bin/sh
# Runs inside the `backup` container: one pg_dump right away, then every 24 hours.
# Dumps older than BACKUP_KEEP_DAYS are deleted.
#
# The server is switched off every night. After power-on Docker restarts the containers without
# `depends_on`, so the database may not be ready yet: wait for it, and try a failed dump again
# in a minute, not in a day.
set -eu

KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

while true; do
    until pg_isready -q; do sleep 2; done
    file="/backups/calories-$(date -u +%Y%m%d-%H%M%S).dump"
    if pg_dump --format=custom --file="$file.partial" && mv "$file.partial" "$file"; then
        echo "$(date -u +%FT%TZ) backup ok: $file ($(du -h "$file" | cut -f1))"
    else
        echo "$(date -u +%FT%TZ) backup FAILED, trying again in a minute" >&2
        rm -f "$file.partial"
        sleep 60
        continue
    fi
    find /backups -name 'calories-*.dump' -mtime "+$KEEP_DAYS" -print -delete
    sleep 86400
done
