# Bitey: guide for coding agents

Bitey is a personal calorie tracker: an iPhone app (Expo / React Native, offline-first, local SQLite)
and a FastAPI server on a home laptop (`vivobook-server`, reached over Tailscale). The server keeps
PostgreSQL, syncs phones, searches Open Food Facts and the web, and runs two local AI models:
qwen3:4b (Ollama) decides what a chat message asks for (log food, change, move or remove an entry,
create a product or a dish: `/act`) and splits food phrases into items, Whisper small (speaches) turns speech into text.
The app also works with no server at all («Use without a server»: no account, no sync, phone
parser and Open Food Facts directly; `local` status in `features/auth`), and can connect one later.
Languages: Ukrainian (default) and English. More in README.md; design decisions in docs/adr/
(local only, not in git).

## Layout

| Path | What |
|---|---|
| `app/` | Expo app. Routes in `src/app/` only re-export screens from `src/features/*`; shared code in `src/shared/` (db, api, ui, i18n). See `app/AGENTS.md` for Expo rules. |
| `server/` | FastAPI, SQLAlchemy, Alembic. Feature modules in `app/modules/*` (auth, sync, catalog, ai); CLI in `app/cli.py`; tools in `tools/` (bench, openapi). |
| `contracts/` | Shared between app and server: `api/openapi.json` (generated), `off/` rules for Open Food Facts. |
| `infra/` | Docker Compose for production, `scripts/` deploy, models, backup, restore. |
| `public/` | README screenshots. |

## Commands (`just` lists all)

| Command | Does |
|---|---|
| `just check` | Everything CI runs: server (ruff, pytest, alembic check), app (tsc, eslint, jest), API types. Run before saying work is done. |
| `just server-test -k name` / `just app-test path` | Part of the tests. Server tests use a throwaway Postgres in Docker (`calories-test-db`, port 55432). |
| `just api-types` | Regenerate `contracts/api/openapi.json` and `app/src/shared/api/schema.d.ts` after changing a server schema. |
| `just deploy` | Production deploy. Use the `bitey-deploy-server` skill, never run it bare. |
| `just ps`, `just logs [svc]`, `just users`, `just ai-log <login>`, `just bench`, `just bench-actions` | Production: status, logs, accounts, what the models were asked and answered, the phrase-parsing and chat-action benchmarks. Read-only. |

Node: `eval "$(fnm env --shell zsh)" && fnm use 24` before npm/npx. Python: `uv run` inside `server/`.

## What an agent can do here

- Edit app and server code, add migrations (`server/alembic/versions/NNNN_*.py`), regenerate API types, run every check.
- Run the API locally against the dev database (`calories_dev` in `calories-test-db`) and the app in the browser preview (`.claude/launch.json`: `app-web-local`).
- Read production over SSH: `ssh vivobook-server "cd traking-calories/infra && docker compose …" </dev/null`. Status, logs, `app.cli` read commands, psql through a heredoc.
- Set Bitey up from scratch stage by stage (`bitey-setup`), deploy the server and install the app on an iPhone (`bitey-deploy-server`, `bitey-install-iphone`), and check production health (`bitey-prod-check`).
- Measure the phrase model: `just bench` saves each run to `server/tools/bench-results/` and compares it with the previous one; `just bench-actions` measures `/act` (the action, then the food phrases through it). Every row of `ai_requests` stores the prompt version (`model@hash`).
- The first step of `/act` (`FIRST_SYSTEM`, the action) is fragile on this 4B model: any change to it, even one more action or a yes/no field, turned corrections into food or removals. Change it only with `just bench-actions` before and after.

## Rules

- **Ask first** before: committing, pushing, deploying, installing on the iPhone, restoring a backup, anything that writes to the production database.
- **Never run sudo.** Prepare the command and let the user run it.
- **Secrets stay on the server.** Never print `infra/.env` or put tokens, passwords, emails or the tailnet name into files or external requests.
- **No test data in production.** Try things on `calories_dev` / `calories_test` locally.
- **Backup before every deploy** (the deploy skill does it). Migrations run on API start (`docker-entrypoint.sh`), so a broken migration takes the API down.
- **Schema changes need a migration** (`just server-migrations` fails otherwise) and new API fields need `just api-types`.
- **Texts in the app go through i18n**: add a key to `app/src/shared/i18n/uk.ts` and `en.ts` (a missing key is a type error).
- **The server is small** (i5-8250U, 8 GB RAM, no GPU). Memory limits are in `docker-compose.yml`; the LLM answers in ~15 s, one request at a time.
- Talk to the user in Ukrainian; code, comments and commit messages in English.
