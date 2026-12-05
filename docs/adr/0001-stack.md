# ADR 0001: Технологічний стек

- Статус: прийнято
- Дата: 2026-12-04

## Контекст

Перший мобільний проєкт автора. Досвід є у вебі й базах даних. Клієнт — iPhone. Сервер — домашній ноутбук (i5-8250U, 8 ГБ RAM, Ubuntu 26.04, Docker). На Mac немає Xcode.

## Рішення

| Шар | Вибір |
|---|---|
| Мобільний застосунок | **Expo (React Native) + TypeScript**, expo-router, розробка через Expo Go |
| Локальна БД на телефоні | **expo-sqlite** (SQL-міграції через `PRAGMA user_version`, типізовані репозиторії) |
| API | **Python 3.12 + FastAPI**, Pydantic, SQLAlchemy 2, Alembic, залежності через `uv` |
| БД на сервері | **PostgreSQL 17** + розширення `pg_trgm` для нечіткого пошуку |
| Контракт | OpenAPI від FastAPI → TS-типи через `openapi-typescript` |
| Розгортання | Docker Compose на `vivobook-server`, деплой через rsync + `docker compose up` |
| Тести | pytest (+ respx для HTTP-моків), Jest для TS |

## Чому

- Expo найближчий до вебдосвіду (React, TS, npm). Expo Go дозволяє запускати застосунок на iPhone без Xcode і без платного акаунта Apple.
- Python — природний вибір для майбутньої голосової фази (Whisper, Ollama). FastAPI сам генерує OpenAPI.
- PostgreSQL автору знайомий, `pg_trgm` закриває пошук за схожістю без окремого пошукового рушія.

## Наслідки

- Node 26 може не підтримуватись Expo, тому для `app/` використовуємо Node 24 LTS через `fnm`.
- Для окремої збірки (без Expo Go) знадобиться Xcode або платний акаунт Apple — рішення у Фазі 5.

## Уточнення (Фаза 4): без ORM на телефоні

Drizzle для expo-sqlite зараз ставиться тільки з RC-версій (`drizzle-orm@rc`) і потребує налаштувань Babel та Metro для `.sql`. Prisma для React Native — окремий нативний модуль, якого немає в Expo Go, а розробка йде саме в Expo Go. Тому локальна БД працює на чистому `expo-sqlite`:

- схема та міграції — `app/src/shared/db/schema.ts` (масив SQL, номер застосованої міграції в `PRAGMA user_version`);
- доступ — вузький інтерфейс `Db` (`app/src/shared/db/db.ts`) і загальний репозиторій `app/src/shared/db/repo.ts`;
- юніт-тести ганяють той самий код на вбудованому SQLite з Node (`node:sqlite`).

Якщо ORM знадобиться, Drizzle лишається першим кандидатом: доменний код від нього не залежить.
