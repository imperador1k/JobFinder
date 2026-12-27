# Discovery architecture

Discovery collects public vacancies from integrated providers and user-supplied links, stores only controlled facts, and queues optional descriptions for controlled extraction.

## Sources

- **SmartRecruiters** (`boards.ts`): public postings API for configured employers; bounded pagination.
- **Greenhouse** (`boards.ts`): public board API for configured employers; location metadata.
- **Ashby** (`boards.ts`): public posting API for configured public boards.
- **Jobicy** (`feeds.ts`): public JSON feed with Portugal filter; validated canonical URL; hourly successful-poll spacing.
- **Remotive** (`feeds.ts`): public JSON API; explicit Portugal/Europe/worldwide eligibility; canonical URL validation; seven-hour successful-poll spacing; attribution and original listing link.
- **Himalayas** (`himalayas.ts`, `boards.ts`): official public search/browse/status API; optional private server-side key; at most one successful refresh per 24 hours, bounded to four search pages, two browse pages and eight tracked-job status checks. Retains controlled facts, provider dates and validated API `applicationLink` only; visible source attribution is shown in the dashboard. Expired listings are excluded and absent tracked jobs are checked for closed/not-found status. Migration 0012 stores only the last successful refresh timestamp and `expires_at`.
- **Manual links / `.eml` alerts**: browser accepts direct listing links and extracts supported links from a local `.eml` (2 MB max), and the worker automatically processes `.eml` files dropped into `DATA_DIR/alerts/` (`alerts.ts`, 2 MB max, 20 files/tick) using shared `references()`. Message content stays local and is deleted/discarded immediately after extraction.

ITJobs remains paused; its importer refuses to run.

## Discovery flow

1. `remember`/preferences determine daily schedule and role keywords.
2. `fetchBoard` / feed adapters fetch public data.
3. Adapters extract only controlled facts (role, seniority, skills, location, model, contract, pay, dates) using local extractors and provider metadata.
4. `insert` stores opportunities keyed by `source:id`, canonical/validated URLs, first-seen/published dates and controlled details. Repeated imports use `onConflictDoNothing` and update verification/closed markers without overwriting manual edits/state; a user-provided full link is preserved.
5. New opportunities are enqueued for description analysis when the source supports it; unsupported sources are marked `unavailable` with `unsupported_source`.
6. A 60-second lease prevents concurrent refresh/daily runs. Daily search runs on the first heartbeat at/after the configured Europe/Lisbon time; off by default.

## Description analysis queue

Source: `apps/server/src/modules/discovery/analysis-queue.ts`, `analyse.ts`.

- Supported sources: SmartRecruiters, Greenhouse, public Ashby and Jobicy (Remotive descriptions are not persisted/analysed in this path).
- Queue states: `pending`, `processing`, `analysed`, `partial`, `failed`, `unavailable`, `retry_scheduled`, `manual_review`.
- Extracts controlled technology, experience, work-condition and work-model codes; discards descriptions/responses.
- Merges hints without overwriting manual corrections; stores `manualFields`.
- Retries transient failures with bounded exponential backoff (6 attempts max, up to one day). Permanent/empty/too-short failures become failed/unavailable/manual states with fixed reasons.
- Extractor version changes requeue analysed/partial/manual-review items without losing manual information.
- Dashboard displays queue summary and lets the user request analysis for one supported vacancy.

## Deduplication and stale items

- References are unique per source + external ID.
- Reposts and cross-site duplicates may still appear as separate opportunities because source IDs differ; matching and UI can show both.
- Repeated discovery refreshes `verifiedAt` and clears `closedAt` when the source returns the item again.
- Existing application state, manual details, checklist ticks, state history and CV versions are preserved across re-imports.

## Application preparation and tracking

- Each opportunity exposes a derived checklist: `conditions` (done only for confirmed compatible `recommended`/`good_match` with no exclusion or closed warning; blocked for exclusions or closed vacancies), `cv` (an approved archived version exists) and `applied` (`state === 'applied'`), plus two explicit manual ticks (`listing_reviewed`, `documents_ready`). Manual ticks are persisted in `application_checklist` (controlled codes/timestamps only) through `PATCH /api/v1/discovery/checklist`; checklist items never change matching.
- Explicit state transitions from `PATCH /api/v1/discovery/item` append a row to `application_state_history` only when the state actually changes; `inbox()` exposes history newest-first. Re-imports and manual detail edits do not clear history.
- `POST /api/v1/discovery/cover-letter` returns a deterministic Portuguese draft grounded only in controlled vacancy facts and CV-visible approved profile entries (skills/public projects/experience with `includeInCv`). It cites only evidenced skills, lists unevidenced vacancy skills as gaps, omits contact details, private entries and original descriptions, is never persisted, leaves the profile file unchanged and returns 422 for missing/invalid profile or unknown role. Nothing is submitted automatically.

## Aggregate learning plan

- `apps/server/src/modules/discovery/gaps.ts` exports `summarizeSkillGaps(items, preferences, evidence)`, called by `inbox()` on every read after feedback; no table, migration or stored state is added.
- Relevant opportunities are open (`!closedAt`), not ignored, not excluded and without `match.exclusions`, with a known role in `preferences.roles`.
- Missing controlled `details.skills` are aggregated only when an approved profile supplies matching evidence (`evidence.skills` plus public CV-visible project/experience tags); otherwise `profileAvailable` is false and `learnable` is empty.
- Output is bounded to the top 20 themes sorted by opportunity count then skill code, containing only controlled skill code, deterministic label/topic (`Estudar e praticar <label>`), opportunity count and integer share.
- Confirmed hard exclusions are reported separately by fixed category (`SENIORITY`, `EXPERIENCE`, `UNPAID`, `PAY`, `SCHEDULE`, `WORK_MODEL`, `LOCATION`, `FINALISTS`, `OTHER`) and never contribute learnable gaps. No titles, descriptions, profile fields or raw data are present, and matching/ranking/feedback/application data are unchanged.

## Failure isolation

- A failing provider is reported in the report/source list and never rolls back successful sources.
- HTTP failures are mapped to fixed reasons; raw responses and titles are not logged or stored.
- Rate limits use successful-poll timestamps; failed calls do not advance them.
- Source availability and terms can change; see `PROVIDERS.md` and `docs/discovery-providers.md`.

## Privacy boundaries

- Only fixed codes, bounded numbers, dates and canonical links are stored.
- Original titles, descriptions, company names from aggregators, contacts and raw provider responses are discarded.
- Logs use fixed fields; diagnostics are aggregate-only (see `PRIVACY.md`).

## Provider constraints and planned work

- M2-01/M2-03 are complete (sessions 11-12, ADR-023/024). Only Himalayas is integrated under the audited conditions; all other new providers remain unverified/blocked or rejected. Recheck official docs/permission before adding providers or changing the deployment model. ITJobs remains paused.
- Legitimate authorised alert/mailbox automation (not authenticated scraping).
- Keep provider failure and duplicate/repost acceptance coverage expanding.
