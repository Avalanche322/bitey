# Bitey

A personal calorie tracker for iPhone, on its own or with your own home server. Say or type what you ate in plain words («два яйця і сирник», “2 eggs and syrnyky”), check what the app understood, tap **Log**, done. No cloud subscription, no ads, and your food diary never leaves your devices.

Repository: `traking-calories`. The app speaks English and Ukrainian: pick one in Settings or in the ☰ menu. Phrases are understood best in Ukrainian.

<p>
  <img src="public/home.png" width="220" alt="Home: calories left, macros, meals">
  <img src="public/chat-offline.png" width="220" alt="Logging a phrase: the app shows what it understood before saving">
  <img src="public/add.png" width="220" alt="Search: own foods first, then Open Food Facts">
</p>

## What, why, for whom

**What.** An iPhone app (Expo / React Native) with its own local database. It works on its own, or together with a small FastAPI server on a home laptop. The server keeps everyone's data in PostgreSQL, syncs the phones, searches the Open Food Facts catalogue and runs two small AI models locally: one to understand chat messages (food to log, or a change to the diary) and one to turn speech into text.

**Why.** Popular trackers either want a subscription, show ads, send your diary to someone else's cloud, or make you dig through menus for every apple. Bitey aims for the opposite:
- logging a meal should take one sentence, typed or spoken;
- the numbers should be trustworthy, so calories are always computed by the app from grams and per-100 g values, never invented by an AI;
- the data should belong to you and stay at home;
- the app should keep working when the server or the network is not there.

**For whom.** One person or a family who:
- want a fast, private food diary on iPhone;
- for the full version, have (or are happy to set up) an always-on machine at home, even an old laptop; without one the app still works on the phone alone;
- eat Ukrainian and Polish food and buy products from Polish, Ukrainian and EU shops (catalogue search is ranked PL → UA → EU);
- are fine with a self-built app installed through Xcode rather than the App Store.

It is not a public service and not a medical tool: the calorie norm is a guideline with safe limits, not advice.

## Interface

| | | |
|---|---|---|
| ![Home](public/home.png) | ![Meals](public/meals.png) | ![Add menu](public/add-menu.png) |
| **Home.** Week strip, calories left, protein / fat / carbs against the goal, meals of the day. | **Meals.** Each meal expands to its entries; tap one to change grams or pieces. | **«+» menu.** Add by voice or by hand; the screen behind it is blurred. |
| ![Search](public/add.png) | ![Offline chat](public/chat-offline.png) | ![Foods](public/foods.png) |
| **Search.** Own foods first, then Open Food Facts, then **Search the web** as a last resort. | **Phrase → entries.** The app shows products, amounts and calories; nothing is saved until **Log**. Here the server is off, so the phone parsed the phrase itself. | **Products and dishes.** One base shared by everyone on the server: products, dishes with a weight per piece. |
| ![Profile](public/settings.png) | ![Goal and settings](public/norm.png) | ![Light theme](public/home-light.png) |
| **Profile.** Sex, age, height, weight, activity and aim give a suggested norm. | **Goal and settings.** Calories and macros, language, theme, account, sync state. | **Light theme.** Light, dark or follow the system. |

## Two ways to use it

The first screen asks how: sign in to your server, or **Use without a server**.

| | Phone only | Phone + home server |
|---|---|---|
| What you need | The app on the iPhone | The app, plus the server (Docker on an always-on machine) and Tailscale |
| Account and sync | No account; the diary lives only on this phone | Account on your server; phones sync, data is backed up daily |
| Chat message | Food only, by the rule-based parser on the phone | Local LLM on the server (qwen3:4b): food, or a change to the diary (see below); the phone's parser when the server is out of reach |
| Voice (**Dictate**) | — (the iOS keyboard's own dictation still works) | Whisper on the server |
| Open Food Facts search and barcode | Directly from the phone | Through the server, cached and shared |
| **Search the web** | — | SearXNG on the server |
| Shared family base of foods | — | ✓ |

**Phone only** suits trying the app or one person who does not want to run a server. The data is gone if the phone is lost, so connect a server when you can: Settings → Account → **Connect a server**. Signing in or creating an account there uploads everything logged so far. The server address is built into the app (`EXPO_PUBLIC_SERVER_URL`); a build without it offers only the phone-only way.

**Phone + home server** is the full version, described in the rest of this README.

## Online and offline with a server

With a server, the phone still writes to its own SQLite first, so logging never waits for the network. What changes is how smart the help is.

| | Online (home server reachable) | Offline (no server, internet available) | No network at all |
|---|---|---|---|
| Diary, goals, own and shared foods | ✓, synced | ✓, synced later | ✓, synced later |
| Chat message (“2 eggs and a cheesecake”, “the coffee was 200 ml”) | Local LLM on the server (qwen3:4b via Ollama): food or a change to the diary | Rule-based parser on the phone, food only | Rule-based parser on the phone, food only |
| Voice (**Dictate**) | Whisper on the server | — (the iOS keyboard's own dictation still works) | — (the iOS keyboard's own dictation still works) |
| Open Food Facts search and barcode | Through the server, cached and shared | Directly from the phone, same rules and limits | — (own foods only) |
| **Search the web** (web search) | ✓ (SearXNG on the server) | — | — |

- **Online** means the phone reaches the server over Tailscale. The server is never exposed to the internet.
- **Offline** kicks in automatically when the server cannot be reached: a network error or timeout, not a server that answered with an error. The phone uses a local phrase parser and asks Open Food Facts itself. The chat says so: “The server is unreachable — parsed the phrase on the phone, without the model”.
- **No network**: everything you already know (your foods, the shared base, recent entries) works; new products from the catalogue wait until you are back online.

## What the chat understands

With the server, the model first decides what a message asks for, then reads what that needs (`POST /api/v1/act`, two calls to the model):

| Message | What happens |
|---|---|
| “borscht and bread for lunch” | Food to log: products, amounts and calories, saved on **Log**. |
| “no, there were two eggs”, “the coffee was 200 ml” | Another amount for an entry of the day. |
| “move the apple to snacks” | The entry moves to another meal. |
| “remove the banana from snacks”, “delete all of lunch” | One entry, or a whole meal, is removed (tap an entry to keep it). |
| “new product hummus, 166 kcal, protein 8, fat 10, carbs 14” | A new product, values per 100 g. |
| “new dish omelette: three eggs, milk 50 ml” | A new dish from my products; the missing ones are listed. |

Everything but logging food shows a card first and changes nothing until it is confirmed. The model only names an entry of the day the phone sent, and the phone checks the rest: the food must be in the message, the amount believable, the products mine. Without the server the chat only logs food. Food takes about 20–40 s (two steps), a change 10–20 s; the first message after a long pause can take a minute while the model reads its prompt.

## Why this design

- **Private by construction.** Data lives on your phone and your home server. The AI models run locally, so food phrases and voice recordings do not go to an AI provider. The only outside requests are catalogue lookups to Open Food Facts and, when you ask, a web search through your own SearXNG.
- **No running costs.** No cloud, no API keys, no subscription. The server is an old laptop with Docker; the models need about 4.5 GB of RAM.
- **Offline-first.** Every write lands locally first and syncs later (last-write-wins, idempotent push, cursor-based pull), so the app is instant and works on a plane.
- **Numbers you can trust.** AI only turns words into "which food, how much". Calories and macros are always grams × per-100 g values computed in the app, and you confirm every entry before it is saved.
- **Fast logging.** One sentence or a voice note instead of searching for each item; a count of pieces uses the weight of one piece.
- **Good catalogue coverage.** Your own and family foods first, then Open Food Facts (ranked for Poland, Ukraine, EU; Cyrillic queries also tried in Latin), then a web search that reads nutrition tables from shop pages and checks them for plausibility.
- **Shared family base.** Products and dishes added by one account are available to all accounts on the server, while diaries stay personal.
- **One behaviour online and offline.** The app and the server share Open Food Facts rules and test examples in `contracts/off/`, and the API types are generated from the server's OpenAPI schema; `just check` fails when either side drifts.
- **Small and maintainable.** One FastAPI service, one Postgres, daily backups with a restore check, one `just` command for everything CI runs.

## Repository

- **app/** — the mobile app (Expo, React Native, TypeScript); works offline with a local SQLite.
- **server/** — the API (FastAPI, Python 3.12) and PostgreSQL on the home server: sync, Open Food Facts catalogue, phrase parsing, voice.
- **contracts/** — what the app and the server share: Open Food Facts rules and examples, the OpenAPI schema.
- **infra/** — Docker Compose, backups, deploy.

## Commands

Everything common is in the [`justfile`](justfile) (`brew install just`); `just` with no arguments lists it:

```bash
just check                    # what CI runs: server (ruff, pytest, alembic check), app (tsc, eslint, jest), API types
just server-fmt               # ruff format + autofix
just deploy                   # deploy to the server
just logs                     # API logs (just logs ollama whisper)
just ai-log <login>           # what was sent to the models and what they answered
just bench                    # phrase parsing benchmark (~10 min)
just bench-actions            # the chat's actions and food phrases on the real model (~40 min)
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the same checks on every push to `main` and on pull requests.


## Server

The stack (`infra/docker-compose.yml`, Compose project `calories`):
- `db` — Postgres 17;
- `api` — FastAPI; migrations run at startup;
- `backup` — daily `pg_dump`, kept for 14 days;
- `ollama` — qwen3:4b, chat messages and phrase parsing;
- `whisper` — Whisper small, voice;
- `searxng` — metasearch for **Search the web**, no ports exposed.

The models take about 4.5 GB of RAM and stay loaded. The API listens only on `127.0.0.1:8000`; `tailscale serve` publishes it to your tailnet.

```bash
# deploy from the Mac (repo root); the first run on the server creates infra/.env with random secrets
# and downloads the models (~4 GB, scripts/models.sh)
./infra/scripts/deploy.sh

# on the server, in ~/traking-calories/infra
docker compose ps                      # service status
docker compose logs -f api             # API logs
docker compose logs -f ollama whisper  # model logs
docker compose exec -T api python - < ../server/tools/bench.py  # phrase parsing benchmark (~10 min)
docker compose exec api python -m app.cli ai-log <login>  # what the models were asked and answered (30 days)
./scripts/restore-check.sh             # trial restore of the latest backup into a throwaway container
./scripts/restore.sh backups/<file>    # restore production from a backup (replaces all data!)
docker compose exec api python -m app.cli list-users              # accounts
docker compose exec api python -m app.cli reset-password <login>  # new password; all sessions end
```

Tests use a disposable database in Docker (`calories-test-db` on `127.0.0.1:55432`, wiped by the tests; `just` starts it for you):

```bash
just server-test              # or: just server-test -k catalog
```

## App

Development happens in **Expo Go**, on an iPhone or in the Xcode iOS Simulator (`npx expo start --ios`). For an iPhone, the Mac and the iPhone must be on the same Wi-Fi, with Expo Go and Tailscale installed on the iPhone. For everyday use, the app is installed on the iPhone as a regular app (see below).

The server address is built into the app: copy `app/.env.example` to `app/.env` and set `EXPO_PUBLIC_SERVER_URL` (leave it empty for a phone-only build). The app holds no secrets: you sign in with a login and password, and the session token is kept in the Keychain.

```bash
cd app
npx expo start        # QR code → open with the iPhone camera → Expo Go
npm test              # unit tests: calculations, local DB, sync, Open Food Facts
npm run typecheck
npx expo lint
```

To develop against a local server, create `app/.env.local` with `EXPO_PUBLIC_SERVER_URL=http://127.0.0.1:8001` (the simulator sees the Mac's localhost). For the web preview, also start the server with `CORS_ORIGINS='["http://localhost:8082"]'`. Run `npx expo start --clear` after changing the address.

The web build (`npx expo start --web`) is only for quick screen checks on the Mac: it has no camera and no Keychain.

### Installing on an iPhone (Xcode, free Apple ID)

A Release build bundles all the JS, so it runs without the Mac and without Expo Go. You need Xcode and CocoaPods (`brew install cocoapods`). The native folder `app/ios/` is generated from `app.json` (`npx expo prebuild`) and is not committed.

Once:
1. Xcode → Settings → Accounts → «+» → Apple ID (a free account gives a "Personal Team").
2. On the iPhone: Settings → Privacy & Security → **Developer Mode** → on (the phone restarts).
3. Connect the iPhone to the Mac with a cable and tap "Trust".

Build and install:

```bash
cd app
npx expo prebuild --platform ios          # after changing app.json or native packages
npx expo run:ios --configuration Release --device   # pick your iPhone from the list
```

The Team ID is set in `app.json` (`ios.appleTeamId`), so you don't need to open Xcode. With a different Apple ID, pick the Team once in `ios/Bitey.xcworkspace` → Signing & Capabilities and replace `appleTeamId`.

After the first install, on the iPhone: Settings → General → VPN & Device Management → trust your Apple ID.

If something goes wrong:
- **"codesign wants to access key" keeps popping up.** Run this once in Terminal and enter the keychain password:
  `security set-key-partition-list -S apple-tool:,apple:,codesign: -s ~/Library/Keychains/login.keychain-db`
- **"You already have a current Development certificate", but nothing gets signed.** The certificate's key is lost. Go to Xcode → Settings → Accounts → Manage Certificates, right-click the greyed-out certificate → Revoke, then «+» → Apple Development.
- **Install fails with `ApplicationVerificationFailed` ("No code signature found").** Modules from a failed build are still cached. Delete `~/Library/Developer/Xcode/DerivedData/Bitey-*` and build again.

Good to know:
- **The signature lasts 7 days** with a free Apple ID. After that the app stops opening; reinstall it with the same command. Data on the phone survives a reinstall, and everything logged is on the server anyway.
- **Turn on Tailscale on the iPhone** to reach the server. Without it the app works offline and syncs later.
- **To avoid weekly reinstalls,** join the Apple Developer Program ($99/year) and use TestFlight via EAS.

### Backups and restore

- **Daily backup.** The `backup` service runs `pg_dump` into `~/traking-calories/infra/backups/` every day and keeps 14 days.
- **Check a backup restores** without touching production: `./scripts/restore-check.sh`. It restores the latest dump into a throwaway container and compares row counts with the live database.
- **Restore production:** `./scripts/restore.sh backups/<file>`. It replaces all data, asks you to type `restore`, and stops the API while it runs.
- **Models are not backed up.** Ollama and Whisper (~4 GB) live in separate volumes; `./scripts/models.sh` downloads them again.
- **Copy dumps off the laptop.** Backups sit on the same laptop as the database, so a disk failure takes both. Copy a fresh dump to the Mac from time to time (`scp vivobook-server:traking-calories/infra/backups/<file> .`).


Food data: [Open Food Facts](https://world.openfoodfacts.org), ODbL.
