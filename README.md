# Traking Calories

Особистий трекер калорій для iPhone з власним домашнім сервером.

- **app/** — мобільний застосунок (Expo, React Native, TypeScript), працює офлайн з локальною SQLite.
- **server/** — API (FastAPI, Python 3.12) + PostgreSQL на `vivobook-server`, синхронізація та каталог Open Food Facts.
- **infra/** — Docker Compose, бекапи, деплой.
- **docs/** — вимоги, архітектура, екрани, рішення (ADR).

## Документація

| Документ | Про що |
|---|---|
| [docs/requirements.md](docs/requirements.md) | Функціональні та нефункціональні вимоги, обсяг v1 |
| [docs/architecture.md](docs/architecture.md) | System design: розгортання, компоненти, модель даних, сценарії |
| [docs/screens.md](docs/screens.md) | Екрани застосунку й користувацькі сценарії |
| [docs/adr/](docs/adr/) | Архітектурні рішення та їх причини |

## Сервер

Стек (`infra/docker-compose.yml`, Compose-проєкт `calories`): `db` (Postgres 17), `api` (FastAPI, міграції застосовуються при старті), `backup` (щоденний `pg_dump`, зберігається 14 днів). API слухає тільки `127.0.0.1:8000`, назовні його публікує `tailscale serve`.

```bash
# деплой з Mac (з кореня репозиторію); при першому запуску на сервері створюється infra/.env з випадковими секретами
./infra/scripts/deploy.sh

# на сервері, у ~/traking-calories/infra
docker compose ps                      # стан сервісів
docker compose logs -f api             # логи API
./scripts/restore-check.sh             # пробне відновлення останнього бекапу в тимчасовий контейнер
./scripts/restore.sh backups/<file>    # відновлення продакшену з бекапу (замінює всі дані!)
grep API_TOKEN .env                    # токен для застосунку
```

Тести (потрібна окрема одноразова БД — вона очищається):

```bash
cd server && TEST_DATABASE_URL=postgresql+psycopg://user@host/calories_test uv run pytest
```

## Стан

- [x] Фаза 0: документація, ADR, інструменти
- [x] Фаза 1: ядро сервера — схема БД, CRUD API, токен, Docker, бекапи
- [x] Фаза 2: каталог Open Food Facts — пошук (PL → UA → ЄС), штрихкод, кеш, adopt
- [x] Фаза 3: синхронізація — `/sync/push` (LWW, ідемпотентний) і `/sync/pull` (курсор `server_seq`)
- [ ] Фаза 4: мобільний застосунок
