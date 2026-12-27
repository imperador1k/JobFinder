# Architecture overview

## System context

JobFinder is a private, local-first career assistant for early-career IT roles in Portugal. It helps one candidate discover public vacancies, review extracted facts, understand fit, prepare truthful CVs and track manual applications. It never submits applications or contacts recruiters.

## Repository layout

| Path | Responsibility |
|---|---|
| `apps/server` | Fastify API, worker, CLI entry points, SQLite/Drizzle database, discovery adapters, fact extraction, matching, analysis queue, CV/cover-letter generation and backups. |
| `apps/web` | React + Vite dashboard, filters, profile editor, link/alert import, CV history, application checklist/cover-letter/state history, aggregate learning-plan panel and evaluation views. |
| `packages/shared` | Zod schemas and shared domain types: candidate profile v2, discovery details, preferences, matching contracts, application contracts, skill-gap summary and taxonomy. |
| `scripts` | Local start/dev orchestration (`start.mjs`, `dev.mjs`) and synthetic-data local browser E2E (`e2e-local.mjs`). |
| `templates` | Example profile and CV assets. |
| `deploy` | Backup systemd templates (not installed). |
| `docs` | Architecture, provider notes, design history and persistent development docs. |

## Runtime processes

```text
browser -> Tailscale Serve / Vite dev proxy -> API 127.0.0.1:4310 -> SQLite (DATA_DIR/jobfinder.db)
                                                     worker -------/
```

- **API (`api.main.ts`)**: serves HTTP routes for health, profile/CV, discovery, preferences (including explicit preference history/restore), application checklist/cover-letter and analysis requests. It enforces access control on every request and binds only to loopback.
- **Worker**: separate process responsible for scheduled daily discovery, provider polling, the persistent analysis queue and optional aggregate Telegram daily notifications. Writes a heartbeat row so the API/UI can show liveness.
- **Database**: SQLite file under `DATA_DIR`, accessed through Drizzle and short synchronous transactions (`writeTransaction`). Leases prevent overlapping discovery or queue jobs.
- **Web app**: Vite/React SPA served locally; development proxy adds the development identity. Production is served behind Tailscale.
- **CLI entry points**: `db:migrate`, `jobs:diagnose` (read-only), `db:backup`, `jobs:import` (paused), `itjobs:check`, `groq:*`, `telegram:check`, `cv`.

## Data flow

1. **Discovery** fetches public provider feeds or accepts manual links/local `.eml` link extraction.
2. **Storage** keeps only controlled facts, canonical links, dates and bounded numeric values. Original titles, descriptions, contacts and raw responses are not persisted.
3. **Analysis queue** fetches supported public descriptions, extracts controlled facts locally, merges suggestions without overwriting manual edits, and retries transient failures with bounded backoff.
4. **Matching** is derived on every inbox read from stored details + preferences + approved candidate evidence. No computed match is persisted.
5. **UI** shows confirmed best matches, promising/review items, questions, reasons, exclusions, CV history, application state, the manual application panel (checklist, cover-letter draft, state history) and an aggregate learning-plan panel.
6. **CV generation** uses profile v2 and optional explicit Groq assistance; Chromium renders offline; approved PDFs are archived in SQLite.
7. **Application preparation** derives a checklist from match status, approved CV versions and explicit state, records controlled status history only on state changes and generates deterministic cover-letter drafts from CV-visible approved profile entries and controlled vacancy facts; drafts are not persisted and nothing is submitted automatically.
8. **Learning plan** derives aggregate learnable skill gaps on every read from controlled skill codes of relevant open roles and approved profile/project evidence; hard exclusions are counted separately and nothing changes matching or is persisted.

## Storage model (high level)

- `jobs` / `job_listings` / `source_syncs`: legacy ITJobs-oriented ingestion tables (paused).
- `opportunities`: discovered/manual vacancies keyed by source + external ID, with JSON details, state, dates, application URL and optional provider expiry.
- `discovery_settings`: single-row preferences, report, lease, daily search and provider refresh markers.
- `preference_history`: explicit saved preference snapshots (newest 50, validated controlled fields) restored through the normal preferences update.
- `telegram_state`: singleton timestamps and attempt counters for optional Telegram daily notifications; no secrets, candidate or vacancy data.
- `opportunity_analyses`: persistent per-opportunity analysis state, attempts, retry schedule, extractor version and manual fields.
- `analysis_queue_settings`: queue lease/singleton settings.
- `cv_versions`: archived PDFs, metadata, content/explanation and status.
- `application_state_history`: explicit state transitions per opportunity (controlled state codes and timestamps only; FK cascade).
- `application_checklist`: explicit manual ticks per opportunity (controlled item codes and timestamps only; composite key; FK cascade).
- `process_heartbeats`: worker liveness.
- Candidate profile lives outside SQLite in `DATA_DIR/cv/profile.json`.

## Failure isolation

- Provider failures are reported per source; successful sources are not rolled back.
- Worker death does not stop the API; UI shows the missing heartbeat.
- Analysis failures are stored with fixed failure reasons and retried with bounded delays; manual information is preserved.
- Optional Telegram failures retry at most three times per Lisbon day (15 minutes apart), are logged with fixed labels and never stop the worker; no other feature depends on them.
- Matching ignores malformed/unknown facts by keeping them unknown rather than inventing values.
- Migrations run only explicitly; API/worker refuse mismatched schema versions.

## Security and privacy boundaries

- Loopback-only API, exact Tailscale identity, host allow-list, origin validation for writes, Funnel rejection.
- Fixed-code logging; no identities or raw requests in logs.
- Privacy-safe diagnostics with aggregate counts only.
- Optional AI/Telegram integrations are opt-in and never required for core operation.
- The optional Himalayas API key is private server-side configuration only; Himalayas listings are not passed to third parties.

See `MATCHING.md`, `DISCOVERY.md` and `PRIVACY.md` for details.
