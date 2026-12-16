#!/bin/sh
# Apply pending migrations, start warming the model, then serve the API.
set -eu

alembic upgrade head
# Load the chat's model in the background; the API does not wait for it. The subshell hands the
# process over to init (`init: true` in docker-compose.yml), which cleans up after it.
(python -m app.modules.ai.warm &)
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'
