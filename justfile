# Common commands of the repo. `just` lists them; `just check` is what CI runs.
# Install: brew install just

set shell := ["bash", "-euo", "pipefail", "-c"]

host := env("DEPLOY_HOST", "vivobook-server")
remote := env("DEPLOY_DIR", "traking-calories")
test_db := "calories-test-db"
test_db_port := "55432"
test_db_url := env("TEST_DATABASE_URL", "postgresql+psycopg://calories@127.0.0.1:" + test_db_port + "/calories_test")

[private]
default:
    @just --list --unsorted

# Everything CI checks: server, app and the API types between them
check: server-check app-check api-check

# ---------- server ----------

# Lint, format check, tests and a migrations check
[group('server')]
server-check: server-lint server-test server-migrations

# ruff lint and format check
[group('server')]
server-lint:
    cd server && uv run ruff check . && uv run ruff format --check .

# Format and autofix with ruff
[group('server')]
server-fmt:
    cd server && uv run ruff format . && uv run ruff check --fix .

# Tests against the disposable test DB (wiped and migrated by the tests): just server-test -k catalog
[group('server')]
server-test *args: test-db
    cd server && TEST_DATABASE_URL="{{ test_db_url }}" uv run pytest -q -p no:warnings {{ args }}

# Models and migrations agree (no autogenerate diff)
[group('server')]
server-migrations: test-db
    cd server && DATABASE_URL="{{ test_db_url }}" uv run alembic upgrade head && DATABASE_URL="{{ test_db_url }}" uv run alembic check

# Start the local test Postgres in Docker if it is not running (removed when stopped)
[group('server')]
test-db:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n "${CI:-}" ]; then exit 0; fi  # CI has its own Postgres service
    if [ -z "$(docker ps -q --filter name=^{{ test_db }}$)" ]; then
        docker run -d --rm --name {{ test_db }} -p 127.0.0.1:{{ test_db_port }}:5432 \
            -e POSTGRES_USER=calories -e POSTGRES_DB=calories_test -e POSTGRES_HOST_AUTH_METHOD=trust \
            postgres:17 >/dev/null
    fi
    # Over TCP: the first-start init server listens only on the socket, then restarts.
    until docker exec {{ test_db }} pg_isready -h 127.0.0.1 -U calories -d calories_test -q; do sleep 0.5; done

# Stop the local test Postgres
[group('server')]
test-db-stop:
    docker stop {{ test_db }}

# ---------- app ----------

# Typecheck, lint and tests
[group('app')]
app-check: app-typecheck app-lint app-test

[group('app')]
app-install:
    cd app && npm ci

[group('app')]
app-typecheck:
    cd app && npx tsc --noEmit

[group('app')]
app-lint:
    cd app && npx expo lint

# Jest: just app-test src/features/chat
[group('app')]
app-test *args:
    cd app && npx jest {{ args }}

# Expo dev server (QR code for Expo Go)
[group('app')]
app-start:
    cd app && npx expo start

# ---------- API contract (server OpenAPI → app types) ----------

openapi := "contracts/api/openapi.json"
api_types := "app/src/shared/api/schema.d.ts"

# Regenerate the OpenAPI schema and the app's TypeScript types from the server's Pydantic models
[group('api')]
api-types:
    #!/usr/bin/env bash
    set -euo pipefail
    mkdir -p "$(dirname {{ openapi }})"
    (cd server && uv run --frozen python -m tools.openapi "../{{ openapi }}")
    (cd app && npx openapi-typescript "../{{ openapi }}" -o "../{{ api_types }}" >/dev/null)

# The committed schema and types match the server's models (run `just api-types` if not)
[group('api')]
api-check:
    #!/usr/bin/env bash
    set -euo pipefail
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    (cd server && uv run --frozen python -m tools.openapi "$tmp/openapi.json")
    (cd app && npx openapi-typescript "$tmp/openapi.json" -o "$tmp/schema.d.ts" >/dev/null)
    if ! diff -u {{ openapi }} "$tmp/openapi.json" || ! diff -u {{ api_types }} "$tmp/schema.d.ts"; then
        echo "API types are out of date with server schemas: run \`just api-types\` and commit the result." >&2
        exit 1
    fi

# ---------- production server ----------

# Copy server/ and infra/ to the server and restart the stack
[group('prod')]
deploy:
    ./infra/scripts/deploy.sh

# State of the services
[group('prod')]
ps:
    ssh {{ host }} "cd {{ remote }}/infra && docker compose ps"

# Follow logs: just logs, just logs ollama whisper
[group('prod')]
logs *services="api":
    ssh -t {{ host }} "cd {{ remote }}/infra && docker compose logs -f --tail 100 {{ services }}"

# Phrase-parsing benchmark on the real model (~10 min), saved and compared with the last run
[group('prod')]
bench:
    #!/usr/bin/env bash
    set -euo pipefail
    out=$(mktemp)
    ssh {{ host }} "cd {{ remote }}/infra && docker compose exec -T api python -" < server/tools/bench.py | tee "$out"
    python3 server/tools/bench_compare.py "$out"
    rm -f "$out"

# The chat's model (/act): actions and food phrases on the real model (~40 min)
[group('prod')]
bench-actions:
    ssh {{ host }} "cd {{ remote }}/infra && docker compose exec -T api sh -c 'cat > /tmp/bench_food.py'" < server/tools/bench.py
    ssh {{ host }} "cd {{ remote }}/infra && docker compose exec -T api python -" < server/tools/bench_actions.py

# What a user said to the models and what came back: just ai-log <username> [--limit 30]
[group('prod')]
ai-log username *args:
    ssh {{ host }} "cd {{ remote }}/infra && docker compose exec -T api python -m app.cli ai-log {{ username }} {{ args }}"

# Accounts and their sessions
[group('prod')]
users:
    ssh {{ host }} "cd {{ remote }}/infra && docker compose exec -T api python -m app.cli list-users"
