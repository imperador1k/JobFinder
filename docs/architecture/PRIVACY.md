# Privacy and access architecture

JobFinder handles personal career data and must remain private by design. This note describes the current controls and rules for future changes.

## Access control

Implemented in `apps/server/src/http/access-control.ts`:

- API binds only to `127.0.0.1`; Tailscale Serve is the intended entry point.
- Every request must carry the single allowed Tailscale login (`ALLOWED_TAILSCALE_LOGIN`, lower-cased, supplied by Serve).
- Host must be `127.0.0.1`, `localhost` or the configured `PUBLIC_ORIGIN` hostname.
- Writes require the exact `PUBLIC_ORIGIN` in the `Origin` header.
- Tailscale Funnel requests are rejected with 403.
- Production configuration requires `DATA_DIR`, allowed login and HTTPS `PUBLIC_ORIGIN`; development identity/origin are rejected.
- Rejections log only fixed reasons, never the identity value.

Never weaken these checks or expose the API/dev proxy beyond loopback/Tailscale.

## Data minimisation

- Opportunities store controlled codes, bounded numbers, dates, canonical/validated links and user decisions. Original titles, descriptions, contacts, raw provider responses and company text from aggregators are not persisted.
- ITJobs legacy tables store only fixed values and canonical URLs; the importer is paused.
- Analysis extracts controlled hints and discards source text/responses.
- Candidate profile v2 lives privately in `DATA_DIR/cv/profile.json`; optional photo in `DATA_DIR/cv/photo.jpg`; optional Groq key in `DATA_DIR/cv/.env.groq` (POSIX 0600); optional Telegram configuration in `DATA_DIR/cv/.env.telegram` (POSIX 0600) or process environment.
- Structured availability date ranges stay inside the private profile JSON; they are not rendered in CVs and are not sent to Groq. Matching ignores them.
- Feedback signals are derived on every read from explicit item states; only bounded scores, fixed reasons and aggregate positive/negative counts are returned. No new personal data is stored and original vacancy content/personal fields never appear in feedback output.
- Aggregate learning-plan skill gaps are derived on every read from controlled technology codes and approved matching evidence; the response contains only controlled skill code, fixed label/topic, bounded counts/share and exclusion category counts. It never includes profile fields, vacancy titles, descriptions, contacts or provider responses and is not persisted.
- Explicit preference history (`preference_history`, migration 0009) stores only timestamped copies of the validated preferences JSON (controlled codes, numbers and booleans; newest 50; no notes, profile fields or vacancy content). It is exposed only through authenticated, origin-protected endpoints; restoring reuses normal validation and history is never sent to Groq or CV rendering.
- Optional Telegram state (`telegram_state`, migration 0010) stores only `last_sent_at`, `last_attempt_at` and `attempts`. The bot token and chat id exist only in process environment or private `DATA_DIR/cv/.env.telegram`; they are never stored in SQLite, exposed via API/UI, logged or committed. Daily payloads contain only aggregate review counts and fixed labels, never vacancy titles, descriptions, contacts, profile fields or provider responses. Tests use synthetic credentials and mocked `fetch`.
- Application tracking (`application_state_history` and `application_checklist`, migration 0011) stores only opportunity keys, controlled state/item codes and timestamps; no notes, profile fields or vacancy content. The cover-letter endpoint reads the private approved profile server-side, returns a deterministic draft only to the authenticated owner with `no-store`, never logs profile fields and never persists the draft. Only CV-visible public profile entries are cited, contact details are omitted, and unevidenced skills are listed as gaps rather than claimed.
- Himalayas discovery (`himalayas.ts`, `boards.ts`, migration 0012) reads only the documented public API. The optional API key comes solely from server/worker process environment or private `DATA_DIR/.env.himalayas` and is never stored in SQLite, sent to the browser, put in URLs/logs or committed. Only controlled vacancy facts, bounded provider dates, the validated official `applicationLink` and expiry/refresh timestamps (`opportunities.expires_at`, `discovery_settings.himalayas_checked`) are stored; descriptions, excerpts, company marketing text and raw responses are discarded.
- Never commit `data/`, databases, CVs, photos, `.env`, real emails, credentials or private profile files.
- Tests use synthetic/fictional data only.

## Logging and errors

- Logs come from `createLogger` and keep identities and raw requests out at every level.
- Error responses use fixed messages; malformed requests must not echo input or secrets.
- Diagnostics (`jobs:diagnose`) return aggregates and fixed labels only. It opens SQLite read-only with `query_only = ON`.

## Optional AI (Groq)

- Off by default; explicit opt-in per use.
- Bounded input/output, timeouts and limited retries.
- Only approved professional facts/tags are sent; never contacts, photos, names, private projects or ITJobs data.
- Strict Zod validation rejects invented facts/extra fields; output is informational or draft, never overrides hard exclusions.
- Tests never use production quota. Keys never reach browser, logs or error messages.
- Invalid/unavailable AI responses fall back to local deterministic behavior.

## Optional Telegram

- Disabled by default (`TELEGRAM_ENABLED=true` required), opt-in, never required for core operation and mocked in tests; no live network/quota in tests.
- Credentials come only from worker/CLI environment or private `DATA_DIR/cv/.env.telegram` (POSIX 0600), never from the browser, API responses or committed files.
- Daily summaries are aggregate-only fixed text; never send candidate contact details, profile fields, private vacancy descriptions or raw provider data.
- Fixed endpoint, timeout, redirect rejection, strict response validation, bounded retries (max three per Lisbon day, 15 minutes apart) and worker failure isolation; errors/logs use fixed labels only.

## Discovery and provider compliance

- Public feeds/APIs only, with verified official documentation and permissions before adding adapters.
- No authenticated scraping, fake accounts, cookies/session automation, recruiter messaging or automatic application submission.
- Local `.eml` alert parsing stays in the browser or the worker's `DATA_DIR/alerts/` drop folder; original `.eml` files are deleted immediately after link extraction and message content/headers/filenames are never stored or logged.
- Provider attribution/rate limits and canonical link rules are respected.

## Backups and data lifecycle

- Backups contain personal CVs and embedded PDF photos; keep them private and on a separate device copy.
- Restore testing uses a fresh synthetic/fresh DATA_DIR before touching real data.
- Migrations are additive where possible and tested on synthetic databases; never recreate a database for normal upgrades.
- Deletion/cleanup of private data requires explicit user intent.

## Verification expectations

- Run privacy-focused tests when touching ingestion, logging, analysis, diagnostics or routes.
- Never claim privacy or browser validation without running the relevant checks.
- Update `KNOWN_ISSUES.md` if any privacy gap is found; do not silently accept it.
