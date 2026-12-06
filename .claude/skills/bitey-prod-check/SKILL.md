---
name: bitey-prod-check
description: "Use when the user asks whether the Bitey server is healthy, after a deploy, when the app cannot sync or the AI is slow or failing, or to check that backups exist and actually restore."
---

# Check production health

Everything here only reads, or works in throwaway containers. Run commands as
`ssh vivobook-server "cd traking-calories/infra && …" </dev/null`. Never print `infra/.env`.

| Check | Command (inside `traking-calories/infra`) | Good |
|---|---|---|
| Services | `docker compose ps` (or `just ps`) | all Up; db and api `(healthy)` |
| API | `curl -fsS http://127.0.0.1:8000/health` | answers |
| Migrations | `docker compose exec -T api alembic current` | the newest file in `server/alembic/versions` |
| Models loaded | `docker compose exec -T ollama ollama ps` | qwen3:4b, `Forever` |
| Memory | `docker stats --no-stream` and `free -h` | under the `mem_limit`s; swap not growing |
| Disk | `df -h / && du -sh backups` | ≥ 15% free |
| Recent errors | `docker compose logs --since 1h api \| grep -iE 'error\|traceback' \| tail -20` | none, or explained |
| Backups | `ls -lt backups \| head -3` | a dump from the last 24 h, not 0 bytes |
| Restore drill | `./scripts/restore-check.sh` | every table `ok` (a newer live row shows `DIFF`, which is expected) |
| Accounts | `just users` | as expected |

## When something is off

- **App cannot sync:** API down or Tailscale. Check `docker compose ps`, then
  `tailscale serve status` on the server (no sudo needed to read it).
- **Phrases slow or 503:** `docker compose logs --since 1h ollama`, `ollama ps` (model unloaded →
  `./scripts/models.sh` reloads it). One request at a time; ~15 s is normal.
- **A phrase was misread:** `just ai-log <login>` shows the input, the answer and the prompt
  version. Suggest adding the phrase with the right answer to `server/tools/bench.py`.
- **Prompt or model changed:** `just bench` (~10 min, holds the model) saves the run and lists
  phrases fixed or broken since the previous run.
- **Backups:** they sit on the same laptop as the database. If the newest copy on the Mac is old,
  suggest `scp vivobook-server:traking-calories/infra/backups/<file> .`

Fixes that restart services, change `.env`, restore data or need sudo: describe them and let the
user decide; prepare sudo commands for the user to run.

## Report

A short table: check, result, and what needs attention first.
