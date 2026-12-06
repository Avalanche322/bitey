---
name: bitey-deploy-server
description: "Use when the user asks to deploy, ship or update the Bitey server on vivobook-server (just deploy), including releases with new Alembic migrations, and when a deploy needs to be checked or rolled back."
---

# Deploy the Bitey server

`just deploy` runs `infra/scripts/deploy.sh`: rsync of `server/`, `contracts/` and `infra/` from
**the working tree** (not from git) to `vivobook-server:traking-calories/`, then
`docker compose up -d --build` and `scripts/models.sh`. The API applies migrations on start
(`server/docker-entrypoint.sh` → `alembic upgrade head`). Deploy only when the user asked for it.

## 1. Before

1. `git status --short server contracts infra`: what will be deployed is what is on disk. If there
   are uncommitted server changes, say so and ask whether to deploy them anyway.
2. `just check` must pass (or at least `just server-check` if only the server changed).
3. New migrations? Compare production with the repo:
   ```bash
   ssh vivobook-server "cd traking-calories/infra && docker compose exec -T api alembic current" </dev/null
   ls server/alembic/versions | tail -3
   ```
   Tell the user which migrations will run and whether any of them drops or rewrites data.

## 2. Backup (always)

```bash
ssh vivobook-server "cd traking-calories/infra && docker compose exec -T backup sh -c 'pg_dump --format=custom --file=/backups/calories-predeploy-\$(date -u +%Y%m%d-%H%M%S).dump' && ls -lh backups | tail -3" </dev/null
```
The `backup` container already has the connection settings, so no secret is needed. Note the
file name: it is the rollback point. Stop if the dump fails or is 0 bytes.

## 3. Deploy

`just deploy` from the repo root, in the background (a few minutes; the first deploy downloads
~4 GB of models). Never print `infra/.env`; deploy.sh creates it on the server if missing.

## 4. Check

```bash
just ps                                   # every service Up, api and db (healthy)
ssh vivobook-server "curl -fsS http://127.0.0.1:8000/health" </dev/null
ssh vivobook-server "cd traking-calories/infra && docker compose exec -T api alembic current" </dev/null   # = newest file in server/alembic/versions
ssh vivobook-server "cd traking-calories/infra && docker compose logs --since 10m api | grep -iE 'error|traceback' | tail -20" </dev/null
```
`models.sh` prints `LLM … ready` and `Speech model … ready`. If the change touched phrase parsing
or the prompt, offer `just bench` (~10 min) to compare with the previous run.

## 5. If it breaks

- **Code only:** check out the last good commit (a worktree is fine) and `just deploy` from there.
- **A migration failed:** the API restarts in a loop; `just logs` shows the Alembic error. Fix the
  migration and deploy again; the failed one ran in a transaction, so the data is unchanged.
- **Data is wrong after a migration:** restore the pre-deploy dump. It is destructive and asks to
  type `restore`, so the user runs it on the server:
  `cd ~/traking-calories/infra && ./scripts/restore.sh backups/calories-predeploy-<time>.dump`,
  then deploy the previous code.

## 6. Report

What was deployed (commits or a short list of changes), migrations that ran, the backup file,
service status and anything odd in the logs.
