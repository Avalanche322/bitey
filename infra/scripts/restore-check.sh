#!/bin/sh
# Restore drill: load a dump into a throwaway Postgres container and compare row counts
# with the live database. Touches nothing in production.
#
# Usage (on the server, in infra/):  ./scripts/restore-check.sh [backups/calories-XXXX.dump]
set -eu

cd "$(dirname "$0")/.."
dump="${1:-$(ls -1t backups/calories-*.dump | head -n1)}"
[ -f "$dump" ] || { echo "no dump found" >&2; exit 1; }
echo "Checking $dump"

tables="products product_aliases recipes recipe_items portions log_entries goals profile"
container="calories-restore-check-$$"

docker run -d --rm --name "$container" -e POSTGRES_PASSWORD=check -e POSTGRES_USER=calories \
    -e POSTGRES_DB=calories postgres:17 >/dev/null
trap 'docker stop "$container" >/dev/null' EXIT

until docker exec "$container" pg_isready -U calories -d calories >/dev/null 2>&1; do sleep 1; done
docker exec -i "$container" pg_restore -U calories -d calories --no-owner < "$dump"

count_rows() {  # prints the row count, or MISSING if the table doesn't exist
    "$@" psql -U calories -d calories -Atc "SELECT count(*) FROM $t" 2>/dev/null || echo MISSING
}

status=0
for t in $tables; do
    live=$(count_rows docker compose exec -T db)
    restored=$(count_rows docker exec "$container")
    mark="ok"; [ "$live" = "$restored" ] || { mark="DIFF"; status=1; }
    printf '%-16s live=%-6s restored=%-6s %s\n' "$t" "$live" "$restored" "$mark"
done
# Rows written after the dump was taken show up as DIFF; that is expected for older dumps.
exit $status
