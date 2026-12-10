# JobFinder: Architecture and Design

**Date:** 2026-12-10
**Status:** Approved on 2026-12-10 with the owner's adjustments, which are included below
**Relation to the v1.0 specification:** the specification ("JobFinder — Especificação Técnica", v1.0) still applies in full, except where this document says it changes something. Section 12 lists every change.

Items marked **(proposal)** are the author's suggestions. Everything else was decided by the owner or verified on 2026-12-10.

## 1. Intent

A personal tool that finds junior Linux, support and infrastructure jobs in Portugal, removes incompatible ones, explains the rest, and prepares a truthful CV for each recommended one. The owner decides and applies.

**Goals:** a short, trustworthy daily list; no daily upkeep; runs without the desktop PC.

**Non-goals:** multiple users, public access, automatic applications or messages, LinkedIn scraping.

**It has failed if** it invents facts about a job or the candidate, presents unknown information as compatible, or needs regular attention to keep running.

## 2. Verified environment

Server facts were read over SSH without sudo and without writing anything.

| | `maquinadeguerra` | `maquinadetacos` | Desktop PC |
|---|---|---|---|
| OS | Ubuntu 26.04.1 LTS | Ubuntu 26.04.1 LTS | Windows 11 |
| Arch / CPU | x86_64, i7 M 620 (SSE4.2, no AVX) | x86_64, i3-2330M (AVX, no AVX2) | x86_64 |
| RAM total / available | 7.0 / 4.7 GiB (0.8 GiB swap in use) | 5.2 / 4.5 GiB | n/a |
| Free on `/` | 114 GB, HDD | 217 GB, SSD, encrypted | n/a |
| systemd | 259 | 259 | n/a |
| Time zone | Europe/Lisbon | Etc/UTC | n/a |
| Node / npm | 22.22.1 / 9.2.0 (Ubuntu package) | not installed | 22.19.0 / 11.13.0 |
| Tailscale Serve | in use on 443 and 8443 | not configured | n/a |
| Other load | Apache, Grafana, Docker, PM2, Samba | Prometheus, NFS | n/a |

**Target server: `maquinadeguerra`** (approved). It already uses Tailscale Serve and has enough free memory. Its root disk is not encrypted, so it should restart unattended after a power cut. `maquinadetacos` is idle and has an SSD, but its encrypted disk may wait for a passphrase at boot. Nothing in the code depends on this choice.

Consequences:

- **Compile TypeScript before running it**, so production does not depend on Node's built-in TypeScript support, which the server's current build lacks.
- **No compiler needed on the server.** `better-sqlite3` 13.2.0 ships a `linux-x64` binary inside the package. This depends on `ignore-scripts=true` in `.npmrc`: without it, `npm ci` ignores the binary and tries to compile. No dependency needs an install script.
- **The installed Chromium is a snap**, which suits a locked-down system user poorly. Use Playwright's own headless shell; Playwright 1.65.2 resolves a build for Ubuntu 26.04. It has not yet been run on this CPU, so that is a deployment preflight check.
- **`/mnt/disco_2` and `/mnt/disco_400gb` hold `www-data` folders that look like Nextcloud storage.** No JobFinder data goes there.
- **The project targets Node 24 LTS** (supported until April 2028), not the installed Node 22, which ends in April 2027. The server's Node 22 belongs to Ubuntu and other applications use it, so it stays untouched. JobFinder gets its own checksummed Node 24 in `/opt/jobfinder/node`.

## 3. Approaches considered

**How background work runs**

| Approach | Trade-off |
|---|---|
| **A. Long-running worker; a systemd timer enqueues the daily run (proposal)** | Manual runs, retries after HTTP 429 and recovery all use one mechanism. Costs one idle Node process. |
| B. Timer starts a one-shot worker that exits | No idle memory, but manual runs and delayed retries need extra systemd units to wake it. |
| C. Everything inside the API (`node-cron`) | Simplest, but a Chromium or worker failure can take the interface down. Ruled out by the requirements. |

**Private access:** Tailscale Serve in front of a loopback-only API, rather than binding the API to the Tailscale address. Serve provides HTTPS and the caller's identity, and the server already uses it.

**Runtime:** native Node under systemd, as required, rather than Docker.

## 4. Runtime architecture

```text
 phone / PC (tailnet)
        | HTTPS :8444, tailnet only
 Tailscale Serve
        | 127.0.0.1:4310
 jobfinder-api.service -----+
   REST + web UI            |
   no API keys, no Chromium |
                            +--> SQLite (WAL), /var/lib/jobfinder
 jobfinder-worker.service --+
   sources, matching, Groq, PDF
        ^ queue in SQLite
 jobfinder-daily.timer (07:00 Europe/Lisbon) -> enqueue-daily (one-shot)
 jobfinder-backup.timer -> online backup (one-shot)
```

- One codebase and one package (`apps/server`) with several entry points. These are separate processes, not microservices.
- **The API never does slow or external work.** "Run search", "analyse" and "generate CV" insert a task and return `202`. The worker executes it.
- **Only the worker receives the Groq and ITJobs keys.** Until it has a queue, the import is a separate command that receives the ITJobs key.
- If the worker is down, the API still answers and shows the worker as stale.

## 5. Scheduling and recovery

Timer (syntax checked with `systemd-analyze calendar` on both servers):

```ini
[Timer]
OnCalendar=*-*-* 07:00:00 Europe/Lisbon
Persistent=true
```

**Daily slot.** Each scheduled run belongs to a slot: the date of the most recent 07:00 in Lisbon. If the server comes back at 03:00, the recovered run fills *yesterday's* slot, so today's 07:00 run still happens. Using the plain calendar date would silently cancel it.

**No duplicates.** `search_runs` has a unique index on `slot_date` for rows where `trigger = 'scheduled'`. The timer and the worker's startup check call the same `enqueueDaily(now)`, which inserts or does nothing. This index was tested with two connections to one database.

**Telling runs apart.** Every run has a permanent identifier:

| Kind | `trigger` | Identifier | Attempts |
|---|---|---|---|
| Scheduled | `scheduled` | `scheduled:2026-12-10` (its slot) | counted on the same run |
| Manual | `manual` | `manual:<uuid>` | counted on the same run |

A retry is never a new run. Each attempt is its own row in `search_run_attempts` with a number, start, end and error. A scheduled run that started late is also marked `catch_up`.

**Catch-up window.** Each source stores a `synced_through` time.

- A run asks each source for everything since its own `synced_through`, minus a 24-hour overlap **(proposal)** for late-indexed listings. Deduplication absorbs the repeats.
- It follows every page until it passes that time. There is no fixed "last day" window, so five days offline means five days of listings.
- `synced_through` moves forward only after every page is stored, and only to the time the sync *started*. A failure halfway leaves it unchanged.
- If a source cannot go back far enough, the run records a visible gap warning.
- ITJobs does not need this window: each import reads its whole list (Phase 1). `synced_through` is the start of the last `completed` row in `source_syncs`.

**Rules:**

- After several days offline, only one catch-up run happens, covering the whole gap.
- A failed run gets at most 3 attempts. A run where some sources failed ends as `partial` and counts as done for that slot; the failed source keeps its old `synced_through`, so the next run recovers it.
- Runs execute one at a time. A manual request during an active run returns that run.
- Tasks carry a lease. After a crash, expired tasks return to the queue. Each step is idempotent, and AI results are cached by job content, profile, prompt and model version, so recovery does not repeat completed Groq calls.
- On `SIGTERM` the worker stops taking tasks, finishes or releases the current one, closes Chromium and SQLite, and exits within 30 seconds.

## 6. Sources

### 6.1 LinkedIn alerts (`.eml` first)

- Initial import is by uploading `.eml` files. Gmail OAuth is postponed, and its verification and data-handling rules will be reviewed before any work on it.
- The parser does not assume one layout. It tries the known structures, keeps whatever it finds, and reports emails it could not read instead of dropping them silently.
- Tracking parameters are removed and the LinkedIn job ID becomes the external ID.
- Real sample emails are needed before this work starts. Until then, the assumption that alerts lack descriptions is unconfirmed.

### 6.2 ITJobs.pt

The adapter was built from the documentation and validated with real listings. Texts can name people, and the terms forbid storing personal data of third parties, so **only fixed values from listings are stored**, and real listings are paused until ITJobs clarifies what is allowed. The [Phase 1 plan](../plans/2026-12-10-phase-1-job-ingestion.md) describes this and lists what is known about the API. These are the traps:

| Behaviour | Handling |
|---|---|
| A single job has a hidden block with half of the API key | Single jobs are not requested. |
| Titles, texts and company fields can name people | Read in memory; only codes from fixed lists are stored. |
| Errors such as a wrong key have status 200 | The body decides, not the status. |
| `work_model` defaults to `0` (on-site) when the employer omits it | `0` is stored as `unknown`. A later phase may find on-site in the text. `1` is remote, `2` is hybrid. |
| `country` also has a default | `PT` is stored as not stated. |
| Salary is **annual gross EUR**; `0` or empty means none | Stored as annual. `0` is no salary. Amounts outside the documented range are not used, because they could be monthly. |
| `contracts`, `country` and `workModel` are missing from some examples | All optional. |
| `phone` is sometimes text, sometimes a number; company contacts are included | Company fields are not read. |
| No rate limit is documented | One request at a time, at most one per second **(proposal)**; respect 429. |

### 6.3 Incomplete listings and enrichment

- A listing without a sufficient description is `incomplete`. "Sufficient" starts as 300 characters of text, configurable **(proposal)**. Only this judgement is stored, not the text.
- Incomplete listings appear in their own section, with **no score, no AI call and no CV**. Explicit facts can still exclude them, such as "Porto (On-site)".
- When a fuller version arrives from another source or is pasted in, the existing listing is enriched, becomes complete and enters the normal pipeline.
- Automatic merging requires the same source and external ID. Titles, companies and texts are not stored, so matching by them, or by a hash of the text, is not possible while the data minimisation of Phase 1 applies. Near matches by stored facts may later be shown as possible duplicates.
- Every field records its source. The facts of a complete text are never replaced by those of a shorter one, and conflicting facts are kept and shown as a warning.

## 7. Salary

- Store the published amount, currency, period and gross/net status unchanged. Derived values are separate fields.
- Annual to monthly uses a configurable number of payments, 14 by default **(proposal)**. The interface shows both, for example "€16,800/year gross (about €1,200 × 14)".
- Part-time also shows the full-time equivalent, only when contracted hours are known.
- Minimum wages are rows with `valid_from`, `amount`, `region` and `status`:

| From | Amount | Status |
|---|---|---|
| 2026-01-01 | €920 | `confirmed` |
| 2027-01-01 | €970 | `announced` |

An `announced` value can produce a warning but never an exclusion. The owner changes it to `confirmed` once the law is published.

## 8. CV generation

- Automatic only for `recommended` jobs (80 or more). For any other complete listing, only when the owner asks.
- The job's stored facts decide what to highlight. All wording comes from the owner's own profile, because the advertisement's text is not kept.
- One PDF at a time. Chromium starts for a batch and closes afterwards, so it uses no memory while idle.
- Rendering has JavaScript and network access disabled, and all text is escaped.
- Ubuntu's AppArmor setting restricts Chromium's own sandbox here. Isolation therefore comes from the systemd unit and the restrictions above, not from weakening the system-wide setting.

## 9. Security and private access

- The API listens only on `127.0.0.1`. The address is fixed in code and there is no setting to change it.
- Tailscale Serve publishes it on port **8444**. Tailscale Funnel, the public feature, supports only 443, 8443 and 10000, so this port cannot be made public by mistake. No router changes.
- **Authentication (approved):** Serve adds `Tailscale-User-Login` to each request after removing any value the client sent. The API accepts only the one configured login. A missing identity gets 401 and any other identity gets 403. This covers every route, including health, the web page and unknown addresses.
- Requests marked `Tailscale-Funnel-Request` are always rejected.
- Devices with a Tailscale tag carry no user identity, so they cannot connect.
- There is no switch to turn authentication off. In development, the Vite proxy adds a fixed local identity, which production configuration rejects.
- **Remaining risk:** a process already running on the server could forge the header. This is accepted for a single-owner machine.
- **Tailnet policy:** before deployment, the owner confirms that the access policy allows only their own devices to reach port 8444.
- **Existing Serve routes** on 443 and 8443 are recorded before and compared after. Only the 8444 route is added, and `tailscale serve reset` is never used.
- Requests that change data must come from the application's own origin, and unknown `Host` values are rejected.
- The web UI and API share one origin, so no CORS headers are sent.

## 10. Server layout and operations

| Path | Content | Owner, mode |
|---|---|---|
| `/opt/jobfinder/releases/<id>`, `current` link | Application, read-only to the service | root, 0755 |
| `/opt/jobfinder/node` | Private Node 24 | root, 0755 |
| `/opt/jobfinder/browsers` | Playwright headless shell | root, 0755 |
| `/etc/jobfinder/api.env`, `worker.env` | Configuration; keys only in `worker.env` | root, 0600 |
| `/var/lib/jobfinder/` | SQLite, PDFs, imported emails | jobfinder, 0700 |
| `/var/backups/jobfinder/` | Backups | jobfinder, 0700 |
| journald namespace `jobfinder` | Structured logs | managed by systemd |

- **User:** `jobfinder`, a system account with no login shell and no `sudo`, `docker` or `lxd` membership.
- **Hardening:** `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `UMask=0077`.
- **Memory limits (proposal, to be measured at deployment):** API 256 MB, worker 1 GB including Chromium, which used at most 400 MB for a small test PDF on Linux. If Chromium is killed for memory, only that PDF task fails.
- **Recovery:** both services restart on failure. A database that needs migration stops startup with exit code 78, which systemd is told not to retry.
- **Logs:** Pino JSON to journald, limited to 200 MB and 30 days **(proposal)**. No separate logrotate setup. Secrets and email bodies are never logged.
- **SQLite access:** every connection sets WAL, `foreign_keys` and a 5-second `busy_timeout`. Writes use short `BEGIN IMMEDIATE` transactions that cannot contain asynchronous work, so no network, AI or PDF step ever holds the write lock.
- **Migrations:** one explicit command, run while both services are stopped. All pending migrations and a foreign key check share one transaction, so a failure leaves the database unchanged. The API and worker never migrate; they refuse to start if the schema is older or newer than the code.
- **Deployment preflight:** disk health (SMART), free memory and disk, existing services and Serve routes, and Node 24, `better-sqlite3` and Chromium each running on this CPU.
- **Backups:** daily through SQLite's online backup, followed by an integrity check. Keep 14 daily and 8 weekly **(proposal)**. A copy on a second machine is decided at deployment.
- **Releases:** build on the PC, copy over Tailscale, install production dependencies, back up, migrate, switch the `current` link, restart, check health. Rollback is the previous link plus the pre-migration backup.

## 11. Repository and dependencies

```text
jobfinder/
├── apps/
│   ├── server/            one package, several processes
│   │   ├── drizzle/       versioned SQL migrations
│   │   └── src/
│   │       ├── api.main.ts, worker.main.ts, migrate.main.ts
│   │       ├── http/      Fastify app and routes
│   │       ├── worker/    worker loop
│   │       ├── config/
│   │       ├── database/
│   │       └── modules/   facts, sources, ingestion, jobs, matching, ai, cv,
│   │                      preferences, scheduler (added in their own phases)
│   └── web/               React + Vite
├── packages/shared/       Zod schemas used by server and web
├── templates/cv/          Phase 5
├── deploy/                systemd units and scripts, Phase 7
├── docs/
└── data/                  local development only, ignored by Git
```

`apps/api` from the specification becomes `apps/server` because it now contains two long-running processes.

**Phase 0 dependencies** (installed and tested together on the PC in a temporary folder):

| Runtime | Version | | Development | Version |
|---|---|---|---|---|
| fastify | 5.12.8 | | typescript | 7.0.2 |
| @fastify/static | 11.0.0 | | vite | 8.4.2 |
| zod | 4.6.7 | | @vitejs/plugin-react | 6.3.1 |
| drizzle-orm | 0.45.4 | | vitest | 5.1.2 |
| better-sqlite3 | 13.2.0 | | drizzle-kit | 0.31.11 |
| pino | 10.4.0 | | type packages for Node 24, React, better-sqlite3 | |
| react, react-dom | 19.3.1 | | | |

`npm audit` reports 0 vulnerabilities in runtime packages and 4 moderate ones in development, all from an old `esbuild` inside `drizzle-kit`. The advisory concerns esbuild's development server, which this project does not use, and the package is not installed on the server.

**Added later:** an email parser (with `.eml` import), `groq-sdk` (Phase 3), `playwright` 1.65.2 (Phase 5), `@fastify/rate-limit` (Phase 6).

**Not used:** `node-cron` (systemd timer), `@fastify/cors` (one origin), `fastify-type-provider-zod` (a few lines replace it and its Swagger peer dependencies), pnpm (npm is already on the server), Redis, Docker.

## 12. Changes to the v1.0 specification

1. Hosted on the Linux server, with separate API and worker processes.
2. `node-cron` is replaced by a systemd timer plus the queue in SQLite.
3. Gmail OAuth is postponed. Until it exists, **success criterion 1 (automatic LinkedIn import) is not met**; LinkedIn needs manual `.eml` uploads. Daily automation comes from ITJobs.
4. ITJobs is the first structured source and starts with a proof of concept.
5. Incomplete listings have their own section without a score.
6. `apps/api` becomes `apps/server`.
7. Node 24 LTS instead of Node 22.
8. Tailscale identity is the authentication method, implemented from Phase 0.

## 13. Phases

| Phase | Content |
|---|---|
| 0 | Foundation: workspace, config, SQLite and migrations, API health, worker skeleton, status page |
| 1 | Phase 0 findings, data model, ITJobs adapter, deduplication |
| Not scheduled yet | Manual and `.eml` import, and enrichment from a second source. The owner left them out of Phase 1 on 2026-12-10 |
| 2 | Preferences, deterministic filters, explainable score, scenarios A to E |
| 3 | Groq extraction, cache, limits, scenario F. No advertisement text may be sent until ITJobs allows it |
| 4 | *Postponed:* Gmail, after the rest is validated |
| 5 | CV template, evidence validation, PDF |
| 6 | Task queue, daily scheduling logic, opportunities page, preferences and source status |
| 7 | Server deployment: units, Tailscale access, identity check, backups and a tested restore |

Each phase gets its own plan and approval. Phase 7 is the first that changes the server, and needs explicit authorisation.

## 14. Phase 0 acceptance criteria

1. A clean checkout passes `npm ci` and `npm run check` (build, type check and tests) on Node 24.
2. `npm run db:migrate` creates the database, and running it again changes nothing.
3. Connections use foreign keys, WAL, a 5-second busy timeout and immediate write transactions, proven by tests.
4. `GET /api/v1/health` reports the database and worker state, validated by a shared Zod schema.
5. API and worker run as separate processes on one database. Killing the worker leaves the API answering, with the worker shown as stale.
6. Both processes shut down cleanly when asked.
7. Invalid configuration, an occupied port and a missing migration each stop startup with a clear message.
8. The API listens only on `127.0.0.1` and accepts only the configured Tailscale identity, on every route.
9. The web page shows the health state, including when the API is unreachable.
10. `.env`, `data/` and build output are ignored by Git, and `.env.example` contains no secrets.
11. `better-sqlite3` and Playwright are verified on Node 24.
12. No code from later phases, no API keys requested, no server changes, no commits.

## 15. Open decisions

| Decision | Needed by |
|---|---|
| Exact Tailscale login to allow, and confirmation of the tailnet policy | Phase 7 |
| ITJobs key | End of Phase 1 |
| Real LinkedIn alert `.eml` files, and the phase for that import | Before `.eml` import |
| Existing CV file and photograph | Phase 5 |
| Second location for backups | Phase 7 |
