#!/bin/sh
# Restore production from a dump. DESTRUCTIVE: replaces the current data.
#
# Usage (on the server, in infra/):  ./scripts/restore.sh backups/calories-XXXX.dump
set -eu

cd "$(dirname "$0")/.."
dump="${1:?usage: restore.sh <dump file>}"
[ -f "$dump" ] || { echo "not found: $dump" >&2; exit 1; }

printf 'This replaces ALL data in the live database with %s. Type "restore" to continue: ' "$dump"
read -r answer
[ "$answer" = "restore" ] || { echo "aborted"; exit 1; }

docker compose stop api
docker compose exec -T db pg_restore -U calories -d calories --clean --if-exists --no-owner \
    < "$dump"
docker compose start api
echo "Restored from $dump"
