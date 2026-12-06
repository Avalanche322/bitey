# Архітектура

System design застосунку. Вимоги: [requirements.md](requirements.md). Екрани: [screens.md](screens.md). Рішення та їх причини: [adr/](adr/).

## Огляд

```
iPhone (Expo app)                                 vivobook-server (Docker Compose)
├─ SQLite (джерело правди офлайн)     ⇄ sync ⇄    ├─ api: FastAPI (Python 3.12, uv)
├─ calc.ts: детермінований розрахунок              │   ├─ CRUD + /sync/pull, /sync/push
├─ сканер штрихкодів (expo-camera)        ──►      │   ├─ /catalog/* → кеш → OFF API; /catalog/web → SearXNG
└─ UI: головний екран + чат додавання, меню ☰    │   └─ /parse (LLM), /transcribe (голос)
                                                    ├─ postgres 17 (+ pg_trgm)
   HTTPS через `tailscale serve`                    ├─ backup (щоденний pg_dump)
   https://vivobook-server.<tailnet>.ts.net         ├─ ollama: qwen3:4b
                                                    ├─ whisper: faster-whisper small
                                                    └─ searxng: метапошук (лише для api)
```

Ключові рішення:
- **Офлайн-синхронізація:** телефон працює з локальною SQLite. Записи мають клієнтські UUID, `updated_at`, `deleted_at` (м'яке видалення) та серверний монотонний `server_seq`. Синхронізація: `push` локальних змін, потім `pull` після курсора. Конфлікти вирішуються за принципом last-write-wins по `updated_at`.
- **Розрахунок нутрієнтів в одному місці, у TS** (`app/src/shared/domain/calc.ts`), бо він потрібен офлайн. Знімок нутрієнтів у `log_entries` пише клієнт.
- **Єдиний чат додавання** (`app/src/features/chat/`) для всіх способів додавання: фраза в полі, голос, штрихкод, картка продукту з OFF. Фразу розбирає LLM на сервері (`/parse`); лише коли сервер недоступний — детермінований парсер (`shared/domain/parse.ts`). Голос сервер перетворює на текст (`/transcribe`, Whisper), далі той самий шлях. LLM лише ділить фразу на продукти й кількості; пошук у моєму каталозі й грами рахує застосунок (`features/chat/phrase.ts`) — [ADR 0008](adr/0008-local-llm-and-whisper.md). Інші екрани передають обраний продукт у чат через `shared/lib/draft.tsx`. Нічого не записується без «Записати».
- **HTTPS:** `tailscale serve` видає валідний сертифікат `*.ts.net`, тож iOS ATS не блокує запити. Публічного доступу немає. Адреса сервера вшита в збірку застосунку, підключення автоматичне.
- **Акаунти:** логін і пароль, сесійний токен у Keychain, щоденник, цілі й профіль прив'язані до `user_id` ([ADR 0007](adr/0007-accounts-and-auth.md)), а продукти й страви — одна спільна база ([ADR 0011](adr/0011-shared-foods.md)).

## Open Food Facts: API замість дампу

Перевірено документацію OFF. API безкоштовне, ключа не потребує, ліміти діють на IP:
- читання продукту (штрихкод): **100 запитів/хв**;
- пошук: ~**10 запитів/хв** (за сторонніми джерелами, офіційно не підтверджено);
- обов'язковий власний `User-Agent` з назвою застосунку;
- при перевищенні повертається HTTP 503.

Для одного користувача цього з запасом досить, тому **дамп у v1 не робимо**. Схема така:
- телефон звертається до OFF через свій сервер: `GET /catalog/search`, `GET /catalog/barcode/{code}`. Лише коли сервер недоступний (немає з'єднання, а не помилка у відповіді), телефон питає OFF напряму тими самими запитами й так само перетворює відповідь (`app/src/shared/api/off.ts`, `catalog.ts`); тоді немає спільного кешу, а «вже збережено» береться з локальних продуктів за `off_code`. Таблиці, поля й ліміти обидві сторони беруть із `contracts/off/rules.json`, а однакову поведінку перевіряють спільні приклади ([ADR 0012](adr/0012-off-on-the-phone.md));
- сервер проксіює запит в OFF і **кешує** кожен отриманий продукт у `catalog_products` (Postgres). Повторні пошуки спершу йдуть у кеш через `pg_trgm`, і лише потім в OFF;
- пошук за назвою йде по всій світовій базі (без фільтра за країною) і віддає назви польською, українською та англійською (`product_name_pl/uk/en`). Пошук за штрихкодом працює глобально;
- debounce 500 мс у полі пошуку, а при 503 сервер чекає й повертає те, що вже є в кеші;
- до OFF ідуть тільки пошукові запити й штрихкоди, без персональних даних.

Дамп (Parquet, з фільтром PL/UA/EU) повертається до плану, тільки якщо ліміт пошуку почне реально заважати.

## Пошук в інтернеті

Коли OFF не знає продукту, кнопка «Шукати в інтернеті» викликає `POST /catalog/web` ([ADR 0010](adr/0010-web-search.md)). Сервер шукає через свій SearXNG (Yahoo, DuckDuckGo) і читає перші сторінки з захистом від SSRF (лише публічні адреси, кожен редирект перевіряється). Значення на 100 г береться з розмітки JSON-LD або вузького вікна тексту, яке читає локальна LLM. Далі йде перевірка правдоподібності (ккал проти Б/Ж/В), і результат кешується в `web_lookups` на 30 днів. Застосунок відкриває форму продукту, вже заповнену, і людина звіряє її з етикеткою перед збереженням.

## Діаграми

Діаграми у форматі Mermaid. GitHub і VS Code показують їх як картинки.

### 1. Контекст і розгортання

```mermaid
flowchart LR
  subgraph Phone["iPhone"]
    App["Expo app<br/>(React Native, TS)"]
    SQLite[("SQLite<br/>локальна БД")]
    Cam["Камера<br/>(штрихкод)"]
    App --- SQLite
    Cam --> App
  end

  subgraph Mac["MacBook (розробка)"]
    Dev["Expo dev server<br/>+ deploy.sh"]
  end

  subgraph Server["vivobook-server · Ubuntu 26.04 · Docker Compose"]
    Serve["tailscale serve<br/>HTTPS *.ts.net"]
    API["api<br/>FastAPI"]
    PG[("postgres 17<br/>+ pg_trgm")]
    Backup["backup<br/>pg_dump щодня"]
    Ollama["ollama · qwen3:4b<br/>whisper · small"]
    Serve --> API
    API --> PG
    Backup --> PG
    API -.-> Ollama
    SearX["searxng<br/>метапошук"]
    API -.-> SearX
  end

  OFF["Open Food Facts API<br/>world.openfoodfacts.org"]

  App -- "Tailscale · HTTPS + Bearer<br/>sync, catalog" --> Serve
  Dev -- "Tailscale · SSH / rsync" --> Server
  Dev -. "JS bundle (Expo Go)" .-> App
  API -- "HTTPS, User-Agent,<br/>≤10 search/хв" --> OFF
  Web["Пошукові системи й сторінки<br/>(Yahoo, DuckDuckGo, сайти)"]
  SearX -- "≤6 пошуків/хв" --> Web
  API -- "сторінки: лише публічні IP" --> Web

  classDef later stroke-dasharray: 5 5,opacity:0.6
```

### 2. Компоненти застосунку і сервера

```mermaid
flowchart TB
  subgraph App["app/src"]
    UI["features/*<br/>Головний екран · Чат додавання · Меню ☰ ·<br/>Продукти · Налаштування"]
    Domain["shared/domain/<br/>calc · dates · parse · types"]
    Repo["shared/db/<br/>SQL-схема + репозиторії"]
    Sync["shared/sync/ + features/sync/<br/>dirty-рядки · push/pull · курсор"]
    Client["shared/api/<br/>типізований клієнт"]
    UI --> Domain
    UI --> Repo
    Repo --> Sync
    Sync --> Client
    UI --> Client
  end

  subgraph Srv["server/app"]
    Routers["modules/*/router<br/>auth · foods · log · sync · catalog · ai"]
    Services["modules/*/service<br/>auth · sync · catalog"]
    OffClient["modules/catalog/off/<br/>client · mapper · translit"]
    Models["modules/*/models + core/<br/>SQLAlchemy 2 · Alembic"]
    Voice["modules/ai/<br/>llm (Ollama) · stt (Whisper)"]
    Routers --> Services
    Services --> Models
    Services --> OffClient
    Routers -.-> Voice
    Voice -.-> Models
  end

  Client -- "HTTPS JSON" --> Routers
  classDef later stroke-dasharray: 5 5,opacity:0.6
```

### 3. Модель даних

```mermaid
erDiagram
  PRODUCTS ||--o{ PRODUCT_ALIASES : "має синоніми"
  PRODUCTS ||--o{ PORTIONS : "має порції"
  RECIPES  ||--o{ PORTIONS : "має порції"
  PRODUCTS ||--o{ LOG_ENTRIES : "записано"
  RECIPES  ||--o{ LOG_ENTRIES : "записано"
  CATALOG_PRODUCTS ||--o| PRODUCTS : "adopt (копія)"
  USERS ||--o{ SESSIONS : "входи"
  USERS ||--o{ PRODUCTS : "автор"
  USERS ||--o{ RECIPES : "автор"
  USERS ||--o{ LOG_ENTRIES : "власник"

  USERS {
    uuid id PK
    text username "унікальний"
    text password_hash "Argon2id"
  }
  SESSIONS {
    uuid id PK
    uuid user_id FK
    text token_hash "SHA-256"
    timestamptz expires_at
  }

  PRODUCTS {
    uuid id PK
    text name "назва (uk)"
    text original_name
    numeric kcal_100g
    numeric protein_100g
    numeric fat_100g
    numeric carbs_100g
    numeric fiber_100g
    text source "manual | off | web"
    text source_url
    text barcode
    text off_code
    timestamptz updated_at
    timestamptz deleted_at
    bigint server_seq
  }
  PRODUCT_ALIASES {
    uuid id PK
    uuid product_id FK
    text alias
  }
  PORTIONS {
    uuid id PK
    uuid product_id FK "або"
    uuid recipe_id FK "або"
    text name "моя порція"
    numeric grams
  }
  RECIPES {
    uuid id PK
    text name
    numeric kcal_100g "з меню, етикетки чи інтернету"
    numeric protein_100g
    numeric fat_100g
    numeric carbs_100g
  }
  LOG_ENTRIES {
    uuid id PK
    date day "локальний день"
    text meal "breakfast|lunch|dinner|snack"
    uuid product_id FK "або"
    uuid recipe_id FK "або"
    numeric grams
    numeric kcal "знімок"
    numeric protein "знімок"
    numeric fat "знімок"
    numeric carbs "знімок"
    text source "manual|barcode|repeat|voice"
  }
  GOALS {
    uuid id PK
    date valid_from
    int kcal
    int protein_g
    int fat_g
    int carbs_g
  }
  CATALOG_PRODUCTS {
    text code PK "штрихкод OFF"
    text name_pl
    text name_uk
    text name_en
    text brand
    text_array countries
    numeric kcal_100g
    jsonb nutriments
    timestamptz fetched_at
  }
```

`PROFILE` (зріст, вага, вік, стать, активність), `GOALS` та решта зв'язків «власник» на діаграмі скорочені. Усі таблиці, крім `CATALOG_PRODUCTS`, `USERS` і `SESSIONS`, синхронізуються і мають `user_id`, `updated_at`, `deleted_at`, `server_seq`. Продукти, синоніми, страви й порції спільні для всіх, і `user_id` там лише автор ([ADR 0011](adr/0011-shared-foods.md)).

### 4. Сценарій: продукт за штрихкодом → запис

```mermaid
sequenceDiagram
  actor U as Я
  participant A as App
  participant L as SQLite
  participant S as API
  participant C as Postgres (кеш)
  participant O as OFF API

  U->>A: сканую штрихкод
  A->>L: шукаю серед моїх products
  alt вже є
    L-->>A: продукт
  else немає
    A->>S: GET /catalog/barcode/{code}
    S->>C: SELECT catalog_products
    alt в кеші
      C-->>S: продукт
    else немає в кеші
      S->>O: GET /api/v2/product/{code}
      O-->>S: JSON
      S->>C: INSERT кеш
    end
    S-->>A: продукт (pl/uk/en)
    U->>A: adopt: назва, синоніми, порція
    A->>L: INSERT products, aliases, portions (dirty)
  end
  A->>U: Чат: продукт + грами
  U->>A: Записати
  A->>A: calc.ts → ккал/Б/Ж/В
  A->>L: INSERT log_entries зі знімком
  A-)S: sync push (у фоні, коли є зв'язок)
```

### 5. Сценарій: офлайн-синхронізація

```mermaid
sequenceDiagram
  participant A as App
  participant L as SQLite
  participant S as API
  participant P as Postgres

  Note over A,L: офлайн: усі зміни пишуться в SQLite<br/>з updated_at, рядок позначається dirty
  A->>A: тригер: старт / foreground / після запису / мережа з'явилась
  A->>L: SELECT dirty rows
  A->>S: POST /sync/push {changes[]}
  S->>P: upsert, якщо incoming.updated_at > stored.updated_at (LWW)
  P-->>S: присвоєно server_seq
  S-->>A: ok + відхилені (застарілі)
  A->>L: зняти dirty
  A->>S: GET /sync/pull?since=cursor
  S->>P: SELECT ... WHERE server_seq > cursor LIMIT 500
  S-->>A: changes[] + new cursor
  A->>L: apply changes (LWW), зберегти cursor
```

### 6. Сценарій: голос (Фаза 6)

```mermaid
sequenceDiagram
  actor U as Я
  participant A as App
  participant S as API
  participant W as Whisper
  participant M as Ollama (qwen3:4b)

  U->>A: тап 🎙, «на сніданок вівсянка і два яйця», ✓
  A->>S: POST /transcribe (m4a)
  S->>W: аудіо + підказка (прийоми їжі, мої назви)
  W-->>S: текст
  S-->>A: {text}
  A->>A: текст у поле: перевіряю, виправляю, ↑
  A->>A: прийом їжі з тексту
  A->>S: POST /parse {text}
  S->>M: фраза, JSON Schema
  M-->>S: {items:[{food, qty, unit, portion, grams_each}]}
  S-->>A: items (503 або 45 с → локальний парсер)
  A->>A: пошук у моєму каталозі, грами, ккал
  A->>S: невідоме → GET /catalog/search (кирилиця, потім латиниця)
  S-->>A: перший результат — у чат з позначкою «перевірте»
  U->>A: перевіряю, Записати
```

## Модель даних: опис

Синхронізовані таблиці мають спільні поля: `id uuid`, `user_id` (лише на сервері: власник приватного рядка або автор спільного), `created_at`, `updated_at`, `deleted_at`, `server_seq`.
- `users`, `sessions`: акаунти й сесії ([ADR 0007](adr/0007-accounts-and-auth.md)); не синхронізуються
- `products`: назва (моя, українською), оригінальна назва, ккал/білки/жири/вуглеводи/клітковина на 100 г, `source` (manual/off/web), `barcode`, `off_code`, `source_url` (сторінка, з якої взято значення)
- `product_aliases`: синонім → product_id (знадобиться для голосу; уже зараз використовується в пошуку)
- `portions`: «моя порція» → product_id або recipe_id, грами
- `recipes`: страва — назва й ккал/Б/Ж/В на 100 г, як у продукту; вага штуки — порція «шт» у `portions`. Інгредієнтів немає: таблицю `recipe_items` і `cooked_weight_g` прибрано міграцією 0012
- `log_entries`: дата (локальний день), прийом їжі, посилання на продукт або страву, грами, **знімок нутрієнтів**
- `goals` (ккал і Б/Ж/В з датою початку дії) та `profile` (стать, дата народження, зріст, вага, активність, мета, темп і бажана вага — для персональної норми, [ADR 0009](adr/0009-calorie-norm.md))

Тільки на сервері: `catalog_products` (кеш OFF: код, назви pl/uk/en, бренд, країни, нутрієнти, `fetched_at`; індекс `pg_trgm`), `web_lookups` (кеш «Шукати в інтернеті»: ключ запиту чи штрихкоду, знахідки, `fetched_at`) і `ai_requests` (журнал parse/transcribe/web).

## Структура репозиторію

```
traking-calories/
├─ docs/requirements.md         функціональні й нефункціональні вимоги
├─ docs/architecture.md         system design: діаграми з розділу вище (Mermaid)
├─ docs/screens.md              опис екранів і користувацьких сценаріїв
├─ docs/adr/                    ADR: стек, синхронізація, розрахунок у TS, OFF через API
├─ contracts/off/               спільні правила OFF і приклади для тестів сервера й застосунку (ADR 0012)
├─ contracts/api/openapi.json   схема API з FastAPI (`just api-types`, не редагується вручну)
├─ infra/docker-compose.yml     api, postgres, backup
├─ infra/scripts/               deploy.sh (rsync + compose up), backup/restore
├─ server/                      FastAPI: app/core (config, db, спільне для синхр. таблиць),
│                               app/modules/{auth,foods,log,sync,catalog,ai}, alembic/,
│                               tests/<модуль>/, tools/ (бенчмарк, вивантаження OpenAPI; не в образі)
├─ app/                         Expo (TypeScript, expo-router)
│  ├─ src/{app (лише маршрути), features/<фіча>, shared/{api,db,domain,lib,sync,ui}}
   └─ src/shared/api/schema.d.ts  TS-типи з contracts/api/openapi.json (openapi-typescript; `just api-check` у `just check`)
```


## Структура застосунку

- `src/app/` — лише маршрути expo-router: кожен файл реекспортує екран своєї фічі (`export { default } from '@/features/foods/add-screen'`), `_layout.tsx` складає провайдери й стек.
- `src/features/<фіча>/` — екрани, компоненти й хуки однієї фічі: `auth` (вхід, сесія), `sync` (провайдер синхронізації), `catalog` (сторінка OFF, сканер), `foods` (продукти, страви, додавання), `chat` (чат додавання, розбір фрази), `log` (запис журналу), `settings` (профіль, норма), `home` (головний екран, календар, меню).
- `src/shared/` — те, що не належить жодній фічі: `api` (клієнт сервера; типи відповідей — зі згенерованого `schema.d.ts`), `db` (SQLite: схема, репозиторій, запити, хуки `useDb`/`useData`), `domain` (розрахунки, дати, розбір фраз), `sync` (рушій push/pull без React), `ui` (кіт компонентів, тема, лого), `lib` (навігація, чернетка запису).
- Правила перевіряє `src/structure.test.ts`: `shared/` не імпортує фічі й маршрути; фіча бере лише `shared/` і фічі раніше в порядку `auth → sync → catalog → foods → chat → log → settings → home`, тож циклів між фічами немає.
- Імпорти між папками — через `@/…`, усередині однієї папки — `./…`.
