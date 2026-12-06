# Bitey

Особистий трекер калорій для iPhone з власним домашнім сервером. Репозиторій `traking-calories`.

- **app/** — мобільний застосунок (Expo, React Native, TypeScript), працює офлайн з локальною SQLite.
- **server/** — API (FastAPI, Python 3.12) + PostgreSQL на `vivobook-server`, синхронізація та каталог Open Food Facts.
- **infra/** — Docker Compose, бекапи, деплой.
- **docs/** — вимоги, архітектура, екрани, рішення (ADR).

## Команди

Усе типове — у [`justfile`](justfile) (`brew install just`), `just` без аргументів показує список:

```bash
just check                    # те саме, що CI: сервер (ruff, pytest, alembic check) і застосунок (tsc, eslint, jest)
just server-fmt               # ruff format + autofix
just deploy                   # деплой на сервер
just logs                     # логи API (just logs ollama whisper)
just ai-log <логін>           # що казали моделям і що вони відповіли
just bench                    # бенчмарк розбору фраз (~10 хв)
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) запускає `just server-check` і `just app-check` на кожен push у `main` і на pull request.

## Документація

| Документ | Про що |
|---|---|
| [docs/requirements.md](docs/requirements.md) | Функціональні та нефункціональні вимоги, обсяг v1 |
| [docs/architecture.md](docs/architecture.md) | System design: розгортання, компоненти, модель даних, сценарії |
| [docs/screens.md](docs/screens.md) | Екрани застосунку й користувацькі сценарії |
| [docs/adr/](docs/adr/) | Архітектурні рішення та їх причини (акаунти — [0007](docs/adr/0007-accounts-and-auth.md), норма калорій — [0009](docs/adr/0009-calorie-norm.md), пошук в інтернеті — [0010](docs/adr/0010-web-search.md), спільна база продуктів — [0011](docs/adr/0011-shared-foods.md), Open Food Facts з телефона без сервера — [0012](docs/adr/0012-off-on-the-phone.md)) |

## Сервер

Стек (`infra/docker-compose.yml`, Compose-проєкт `calories`): `db` (Postgres 17), `api` (FastAPI, міграції застосовуються при старті), `backup` (щоденний `pg_dump`, зберігається 14 днів), `ollama` (qwen3:4b, розбір фраз), `whisper` (Whisper small, голос) і `searxng` (метапошук для «Шукати в інтернеті», без портів назовні). Моделі займають ~4,5 ГБ RAM і завжди тримаються в пам'яті. API слухає тільки `127.0.0.1:8000`, назовні його публікує `tailscale serve`.

```bash
# деплой з Mac (з кореня репозиторію); при першому запуску на сервері створюється infra/.env з випадковими секретами
# і завантажуються моделі (~4 ГБ, scripts/models.sh)
./infra/scripts/deploy.sh

# на сервері, у ~/traking-calories/infra
docker compose ps                      # стан сервісів
docker compose logs -f api             # логи API
docker compose logs -f ollama whisper  # логи моделей
docker compose exec -T api python - < ../server/tools/bench.py  # бенчмарк розбору фраз (~10 хв)
docker compose exec api python -m app.cli ai-log <логін>  # що казали моделям і що вони відповіли (30 днів)
./scripts/restore-check.sh             # пробне відновлення останнього бекапу в тимчасовий контейнер
./scripts/restore.sh backups/<file>    # відновлення продакшену з бекапу (замінює всі дані!)
docker compose exec api python -m app.cli list-users              # акаунти
docker compose exec api python -m app.cli reset-password <логін>  # новий пароль, усі сесії завершуються
```

Тести (одноразова БД у Docker, `calories-test-db` на `127.0.0.1:55432`, очищається тестами — `just` піднімає її сам):

```bash
just server-test              # або: just server-test -k catalog
```

## Застосунок

Розробка йде в **Expo Go**: на iPhone (Mac і iPhone в одній Wi-Fi мережі, на iPhone потрібні Expo Go і Tailscale) або в iOS-симуляторі Xcode (`npx expo start --ios`). Для щоденного користування застосунок встановлюється на iPhone як звичайний (див. нижче).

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

### Встановлення на iPhone (Xcode, безкоштовний Apple ID)

Release-збірка містить увесь JS усередині, тож працює без Mac і без Expo Go. Потрібні Xcode і CocoaPods (`brew install cocoapods`). Нативна папка `app/ios/` генерується з `app.json` (`npx expo prebuild`) і не комітиться.

Один раз:
1. Xcode → Settings → Accounts → «+» → Apple ID (безкоштовний акаунт дає «Personal Team»).
2. На iPhone: Налаштування → Конфіденційність і безпека → **Режим розробника** → увімкнути (телефон перезавантажиться).
3. Підключити iPhone кабелем до Mac і натиснути «Довіряти».

Збірка й встановлення:

```bash
cd app
npx expo prebuild --platform ios          # після зміни app.json або нативних пакетів
npx expo run:ios --configuration Release --device   # вибрати свій iPhone у списку
```

Team ID записано в `app.json` (`ios.appleTeamId`), тож Xcode відкривати не треба. Інший Apple ID: один раз вибрати Team в `ios/Bitey.xcworkspace` → Signing & Capabilities і замінити `appleTeamId`.

Після першого встановлення: на iPhone Налаштування → Загальні → VPN і керування пристроєм → довіряти своєму Apple ID.

Якщо щось пішло не так:
- **Вікно «codesign wants to access key» з'являється знову й знову.** Один раз виконати в Терміналі й ввести пароль сховища ключів:
  `security set-key-partition-list -S apple-tool:,apple:,codesign: -s ~/Library/Keychains/login.keychain-db`
- **«You already have a current Development certificate», а підпису немає.** Ключ сертифіката загубився: Xcode → Settings → Accounts → Manage Certificates → правий клік по сірому сертифікату → Revoke, потім «+» → Apple Development.
- **Встановлення падає з `ApplicationVerificationFailed` («No code signature found»).** У кеші лишились модулі з невдалої збірки: видалити `~/Library/Developer/Xcode/DerivedData/Bitey-*` і зібрати знову.

- З безкоштовним Apple ID підпис діє **7 днів**: після цього застосунок перестає відкриватися, і його треба перевстановити тією самою командою. Дані на телефоні при перевстановленні зберігаються, а все записане й так є на сервері.
- На iPhone має бути увімкнений Tailscale, інакше застосунок працює офлайн і синхронізується пізніше.
- Без перевстановлень раз на тиждень — Apple Developer Program ($99/рік) і TestFlight через EAS.

### Бекапи й відновлення

- Сервіс `backup` щодня робить `pg_dump` у `~/traking-calories/infra/backups/` і тримає 14 днів.
- Перевірка, що бекап відновлюється (продакшн не змінює): `./scripts/restore-check.sh` — відновлює останній дамп у тимчасовий контейнер і порівнює кількість рядків з живою базою.
- Відновлення продакшену: `./scripts/restore.sh backups/<file>` — замінює всі дані, просить ввести `restore`. API на час відновлення зупиняється.
- Моделі (Ollama і Whisper, ~4 ГБ) лежать в окремих томах і в бекап не входять: `./scripts/models.sh` завантажує їх заново.
- Бекапи лежать на тому самому ноутбуці, що й база. Від поломки диска вони не рятують: час від часу копіюйте свіжий дамп на Mac (`scp vivobook-server:traking-calories/infra/backups/<file> .`).

## Стан

- [x] Фаза 0: документація, ADR, інструменти
- [x] Фаза 1: ядро сервера — схема БД, CRUD API, токен, Docker, бекапи
- [x] Фаза 2: каталог Open Food Facts — пошук (PL → UA → ЄС), штрихкод, кеш, adopt
- [x] Фаза 3: синхронізація — `/sync/push` (LWW, ідемпотентний) і `/sync/pull` (курсор `server_seq`)
- [x] Фаза 4: мобільний застосунок — екрани, офлайн-БД, синхронізація, сканер (перевірено у веб-перегляді та iOS-симуляторі; камера — тільки на справжньому iPhone)
- [x] Фаза 4б: акаунти (логін і пароль, кілька користувачів), автоматичне підключення до сервера (задеплоєно, міграція `0004` у продакшні)
- [x] Фаза 4в: UI/UX — один головний екран без вкладок (хедер з лого й анімованим меню ☰ — тема, мої продукти, налаштування; тиждень, калорії й Б/Ж/В, прийоми їжі, поле вводу зі сканером унизу); чат додавання фразою з підтвердженням «Записати»; рожевий акцент, градієнти; світла, темна й системна тема; без профілю й онбордингу; зона дотику 44 pt; пароль від 4 символів. Голос перенесено у Фазу 6, місячний календар не потрібен
- [ ] Фаза 5: збірка на iPhone (Xcode, dev build) і тиждень реального використання
- [x] Фаза 6: розбір фраз локальною LLM (Ollama, qwen3:4b, `/parse`) і голос (Whisper small, `/transcribe`) на сервері; мікрофон «тап → Готово/Скасувати» (до 30 с), текст з голосу спершу потрапляє в поле для перевірки; без сервера — локальний парсер, а Open Food Facts телефон питає напряму за спільними правилами `contracts/off/` ([ADR 0012](docs/adr/0012-off-on-the-phone.md), [ADR 0008](docs/adr/0008-local-llm-and-whisper.md))
- [x] Персональна норма: профіль і мета в Налаштуваннях, розрахунок ккал і Б/Ж/В з безпечними межами ([ADR 0009](docs/adr/0009-calorie-norm.md)); на сервері потрібна міграція `0005`
- [x] «Шукати в інтернеті»: коли Open Food Facts не знає продукту — SearXNG, читання сторінок (JSON-LD або локальна LLM), перевірка правдоподібності, форма продукту для звірки з етикеткою ([ADR 0010](docs/adr/0010-web-search.md)); на сервері потрібна міграція `0009` (перед деплоєм — бекап)
- [x] Страви без інгредієнтів: назва, ккал і Б/Ж/В на 100 г, вага однієї штуки; «Додати» в прийомі їжі — продукт чи страва, у грамах або штуках; на сервері потрібна міграція `0010`
- [x] Спільна база продуктів і страв для всіх користувачів ([ADR 0011](docs/adr/0011-shared-foods.md)); без «улюблених» і без інгредієнтів страв (`recipe_items`); на сервері потрібні міграції `0011` і `0012` (перед деплоєм — бекап; спершу оновити застосунок на телефоні)
