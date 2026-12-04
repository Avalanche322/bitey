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

## Стан

Фаза 0 (фундамент). Інструкції з розгортання з'являться разом із кодом сервера.
