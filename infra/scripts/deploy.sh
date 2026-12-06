#!/bin/sh
# Deploy from the Mac: copy server/, contracts/ and infra/ to the server and (re)start the stack.
#
# Usage (from the repo root):  ./infra/scripts/deploy.sh
set -eu

HOST="${DEPLOY_HOST:-vivobook-server}"
REMOTE_DIR="${DEPLOY_DIR:-traking-calories}"

cd "$(dirname "$0")/../.."

rsync -az --delete \
    --exclude '.venv' --exclude '__pycache__' --exclude '.pytest_cache' --exclude '.ruff_cache' \
    --exclude '.env' --exclude 'backups/' \
    server contracts infra "$HOST:$REMOTE_DIR/"

# Create infra/.env with random secrets on first deploy. Values never leave the server.
ssh "$HOST" "cd $REMOTE_DIR/infra && if [ ! -f .env ]; then
    umask 077
    printf 'POSTGRES_PASSWORD=%s\nREGISTRATION_ENABLED=true\nBACKUP_DIR=./backups\n' \
        \"\$(openssl rand -hex 24)\" > .env
    echo 'Created infra/.env with new secrets'
fi
if ! grep -q '^SEARXNG_SECRET=' .env; then
    printf 'SEARXNG_SECRET=%s\n' \"\$(openssl rand -hex 24)\" >> .env
    echo 'Added SEARXNG_SECRET to infra/.env'
fi
mkdir -p backups
chmod +x scripts/*.sh
docker compose up -d --build --remove-orphans
./scripts/models.sh
docker compose ps"
