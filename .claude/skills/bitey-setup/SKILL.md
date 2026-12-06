---
name: bitey-setup
description: "Use when the user wants to set up Bitey from scratch or on a new machine: choosing phone-only or phone + home server, preparing the server, Tailscale, the first deploy, backups, the first iPhone install and the first account, stage by stage."
---

# Set up Bitey from scratch, stage by stage

Go one stage at a time. Each stage ends with a **check**; do not start the next stage until it
passes, and tell the user where you are ("stage 3 of 7"). Commands that need `sudo`, passwords,
Apple ID or Tailscale sign-in are the user's: prepare them, the user runs them. Never print
`infra/.env`. Ask before deploying and before installing on the iPhone.

The deploy recipes use the SSH alias in `DEPLOY_HOST` (default `vivobook-server`) and the folder
`DEPLOY_DIR` (default `traking-calories`) in the server user's home. For another machine, the user
sets `DEPLOY_HOST` in their shell or uses the same alias name in `~/.ssh/config`.

## 1. Choose the way

| | Phone only | Phone + home server |
|---|---|---|
| Needs | Mac with Xcode, iPhone | the same + an always-on machine (8 GB RAM, ~15 GB disk, Docker; tested on x86-64) |
| Stages | 6, then «Use without a server» in the app | 2 → 7 |

Phone only: build with an empty `EXPO_PUBLIC_SERVER_URL` (or keep it and choose «Use without a
server» on the first screen). A server can be connected later from Settings.

**Check:** the user has said which way.

## 2. Prepare the machine (server only)

On the server, as the user, with sudo (prepare the exact commands, they run them):
- Ubuntu Server LTS, a user with sudo, OpenSSH; from the Mac `ssh-copy-id <user>@<server>`, then
  `PasswordAuthentication no` and `PermitRootLogin no` in `/etc/ssh/sshd_config`.
- A laptop must not sleep: `HandleLidSwitch=ignore` (and `…ExternalPower`, `…Docked`) in
  `/etc/systemd/logind.conf`, `systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.
  If the battery supports a charge limit (e.g. `/sys/class/power_supply/BAT0/charge_control_end_threshold`), 80% is kinder to it.
- Docker Engine with the Compose plugin from the official Ubuntu instructions on docs.docker.com,
  then `usermod -aG docker <user>` and log in again.

**Check:** from the Mac `ssh <host> "docker compose version && free -h && df -h /" </dev/null`:
Compose answers, RAM ≥ 8 GB, ≥ 15 GB free.

## 3. Network: Tailscale (server only)

- Tailscale on the server (`tailscale up`, the user signs in), on the Mac and on the iPhone, one tailnet.
- In the Tailscale admin console: MagicDNS and HTTPS certificates on.
- `~/.ssh/config` on the Mac: `Host <alias>` → the server's Tailscale name, its user, the key.
- No ports are opened on the router; the API is published only inside the tailnet (stage 4).

**Check:** `ssh <alias> hostname </dev/null` works over Tailscale; `tailscale status` on the Mac
lists the server.

## 4. First deploy (server only)

1. `just check` passes on the Mac.
2. With the user's go-ahead: `DEPLOY_HOST=<alias> just deploy`, in the background. The first run
   creates `infra/.env` with random secrets on the server and downloads the models (~4 GB,
   10–20 min).
3. Publish the API in the tailnet (the user runs it on the server):
   `sudo tailscale serve --bg 8000`. `tailscale serve status` shows `https://<server>.<tailnet>.ts.net`.

**Check:** follow `bitey-prod-check` (all services healthy, models loaded) and from the Mac
`curl -fsS https://<server>.<tailnet>.ts.net/health`.

## 5. Backups (server only)

- The `backup` service makes a dump right after start, then every 24 h, kept 14 days.
- Restore drill: `ssh <alias> "cd traking-calories/infra && ./scripts/restore-check.sh" </dev/null`.
- Copy a dump off the machine: `scp <alias>:traking-calories/infra/backups/<file> <somewhere safe>`.

**Check:** a non-empty `backups/calories-*.dump` exists and the restore drill prints only `ok`.

## 6. The app on the iPhone

- Once: Xcode with a free Apple ID (Personal Team), CocoaPods, Developer Mode on the iPhone.
  The user signs in to Xcode; never enter their password. Another Apple ID: change
  `ios.appleTeamId` in `app/app.json` to their Team ID.
- `app/.env` from `app/.env.example`: `EXPO_PUBLIC_SERVER_URL=https://<server>.<tailnet>.ts.net`
  (empty for phone only).
- Then follow `bitey-install-iphone`. The free signature lasts 7 days.

**Check:** the app opens on the iPhone and shows the first screen with the server address (or
only «Use without a server» in a phone-only build).

## 7. First account (server only)

- With Tailscale on, the user signs up in the app («Sign up»). Every account on the server shares
  the base of products and dishes; diaries stay personal.
- When everyone who needs one has an account, close sign-up: set `REGISTRATION_ENABLED=false` in
  `infra/.env` on the server and `docker compose up -d api` (the user edits `.env`, or confirms that you
  do it without printing the file).

**Check:** `just users` lists the accounts; a meal logged on the phone shows up there after a sync
(Settings → Sync shows «Synced …»).

## Done

Summarise: the chosen way, the server address, where backups are, when the iPhone signature runs
out (7 days), and the skills for later: `bitey-deploy-server`, `bitey-install-iphone`, `bitey-prod-check`.
