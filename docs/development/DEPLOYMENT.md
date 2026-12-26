# Deployment and recovery notes

JobFinder is not deployed or updated automatically by this repository. No deployment was performed in this session. Never deploy, migrate production, or modify the server without explicit authorisation.

## Topology

```text
browser -> Tailscale Serve / Vite -> Fastify API on 127.0.0.1:4310 -> SQLite data/jobfinder.db
                                                         worker ------/
```

- API and worker are separate processes. If the worker stops, the API keeps answering and health shows it.
- `NODE_ENV=production` requires `DATA_DIR`, `ALLOWED_TAILSCALE_LOGIN` and HTTPS `PUBLIC_ORIGIN`. Development defaults are rejected in production.
- The API never holds the ITJobs key or Groq key in the browser. Groq key stays server-side in private files/environment.
- Private data under `DATA_DIR`: `jobfinder.db`, `backups/`, optional `.env.himalayas`, `cv/profile.json`, optional `cv/photo.jpg`, `cv/.env.groq` and `cv/.env.telegram`.
- Optional Telegram notifications are disabled by default. Configure `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and optional `TELEGRAM_DAILY_TIME` in the worker/CLI environment, or in private `DATA_DIR/cv/.env.telegram` (mode 0600 on POSIX). Run `npm run telegram:check` to validate and send one fixed test message. Credentials never enter SQLite, logs or the browser; `telegram_state` stores only timestamps and attempt counts. Restart the worker after changing configuration.
- Himalayas discovery works without a key; an optional API key may be set in the server/worker environment or private `DATA_DIR/.env.himalayas` (mode 0600 on POSIX). It is read server-side only; restart the worker after changing it. The adapter refreshes at most once per 24 hours and keeps only controlled facts, validated application links and expiry dates.

## Pre-deployment checklist (requires authorisation)

1. Confirm the requested revision and that the working tree contains only intended changes.
2. Stop only the affected API/worker units; preserve repository status.
3. Run `npm run db:backup` and copy `data/cv/profile.json` and optional photo to a separate private location.
4. Verify the newest `backups/*/jobfinder.db` passes integrity and foreign-key checks.
5. Update only after backup verification: `git pull --ff-only`, `npm ci`, `npm run build`, `npm run db:migrate`.
6. Start API and worker through the existing dedicated Node 24 runtime.
7. Verify loopback API, Tailscale identity access, worker heartbeat, CV history and profile file.

## Rollback

Restore the verified database and previous Git revision while preserving private CV files. Never discard private candidate data during rollback. Restore profile/photo/key files only from the verified private copy.

## Backups

- `npm run db:backup` uses SQLite online backup, checks integrity and foreign keys, then names the verified snapshot `jobfinder.db` under `<DATA_DIR>/backups/<timestamp>/`.
- Incomplete snapshots must be ignored.
- Keep a second private copy on a different device.
- Test recovery with a fresh `DATA_DIR` containing only the restored database before starting the app.
- `deploy/` contains systemd user service/timer templates for backup only. They are not installed or enabled. Review paths and permissions before any owner-approved use.

## Diagnostics and verification

- Read-only diagnosis: `DATA_DIR=<path> npm run jobs:diagnose` (add `-- --json` for JSON). It never prints private data and modifies nothing.
- Run `npm run jobs:diagnose` only after the database schema is current; an old schema returns a safe instruction to migrate.
- Existing database backups contain personal CVs and embedded photos. Keep them private and out of Git.
- Additive migrations 0009 (`preference_history`), 0010 (`telegram_state`), 0011 (`application_state_history`, `application_checklist`) and 0012 (Himalayas refresh/expiry fields) are pending the next authorised deployment; run `npm run db:migrate` only after a verified backup with the API/worker stopped.

## Access and network rules

- Fastify binds to `127.0.0.1` only.
- Requests must carry the single allowed Tailscale login and a permitted host. Writes require the exact `PUBLIC_ORIGIN`.
- Tailscale Funnel requests are rejected.
- Do not alter Tailscale, firewall, Nextcloud, Pi-hole, global Node.js or production server configuration without explicit authorisation.
