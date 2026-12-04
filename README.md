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
| [docs/adr/](docs/adr/) | Архітектурні рішення та їх причини (акаунти — [0007](docs/adr/0007-accounts-and-auth.md)) |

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
docker compose exec api python -m app.cli list-users              # акаунти
docker compose exec api python -m app.cli reset-password <логін>  # новий пароль, усі сесії завершуються
```

Тести (потрібна окрема одноразова БД — вона очищається):

```bash
cd server && TEST_DATABASE_URL=postgresql+psycopg://user@host/calories_test uv run pytest
```

## Застосунок

Розробка йде в **Expo Go**: на iPhone (Mac і iPhone в одній Wi-Fi мережі, на iPhone потрібні Expo Go і Tailscale) або в iOS-симуляторі Xcode (`npx expo start --ios`).

Адреса сервера вшивається в збірку: скопіюйте `app/.env.example` у `app/.env` і вкажіть `EXPO_PUBLIC_SERVER_URL`. Секретів у застосунку немає: вхід за логіном і паролем, токен сесії лежить у Keychain ([ADR 0007](docs/adr/0007-accounts-and-auth.md)).

```bash
cd app
npx expo start        # QR-код → відкрити камерою iPhone → Expo Go
npm test              # юніт-тести: розрахунки, локальна БД, синхронізація
npm run typecheck
npx expo lint
```

Для розробки проти локального сервера: `app/.env.local` з `EXPO_PUBLIC_SERVER_URL=http://127.0.0.1:8001` (симулятор бачить localhost Mac), а для веб-перегляду ще й `CORS_ORIGINS='["http://localhost:8082"]'` у сервера. Після зміни адреси запускайте `npx expo start --clear`.

Веб-версія (`npx expo start --web`) — тільки для швидкої перевірки екранів на Mac: камери й Keychain там немає, а до сервера браузер не достукається (CORS).

## Стан

- [x] Фаза 0: документація, ADR, інструменти
- [x] Фаза 1: ядро сервера — схема БД, CRUD API, токен, Docker, бекапи
- [x] Фаза 2: каталог Open Food Facts — пошук (PL → UA → ЄС), штрихкод, кеш, adopt
- [x] Фаза 3: синхронізація — `/sync/push` (LWW, ідемпотентний) і `/sync/pull` (курсор `server_seq`)
- [x] Фаза 4: мобільний застосунок — екрани, офлайн-БД, синхронізація, сканер (перевірено у веб-перегляді та iOS-симуляторі; камера — тільки на справжньому iPhone)
- [x] Фаза 4б: акаунти (логін і пароль, кілька користувачів), автоматичне підключення до сервера (задеплоєно, міграція `0004` у продакшні)
- [x] Фаза 4в: UI/UX — один головний екран без вкладок (хедер з лого й анімованим меню ☰ — тема, мої продукти, налаштування; тиждень, калорії й Б/Ж/В, прийоми їжі, поле вводу зі сканером унизу); чат додавання фразою з підтвердженням «Записати»; рожевий акцент, градієнти; світла, темна й системна тема; без профілю й онбордингу; зона дотику 44 pt; пароль від 4 символів. Голос перенесено у Фазу 6, місячний календар не потрібен
- [ ] Фаза 5: збірка на iPhone (Xcode, dev build) і тиждень реального використання
- [ ] Фаза 6: розумний розбір тексту й голосу через LLM на сервері (`/parse`), мікрофон у чаті
