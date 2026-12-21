# Discovery architecture

Discovery collects public vacancies from integrated providers and user-supplied links, stores only controlled facts, and queues optional descriptions for controlled extraction.

## Sources

- **SmartRecruiters** (`boards.ts`): public postings API for configured employers; bounded pagination.
- **Greenhouse** (`boards.ts`): public board API for configured employers; location metadata.
- **Ashby** (`boards.ts`): public posting API for configured public boards.
- **Jobicy** (`feeds.ts`): public JSON feed with Portugal filter; validated canonical URL; hourly successful-poll spacing.
- **Remotive** (`feeds.ts`): public JSON API; explicit Portugal/Europe/worldwide eligibility; canonical URL validation; seven-hour successful-poll spacing; attribution and original listing link.
- **Manual links / `.eml` alerts**: browser accepts direct listing links and extracts supported links from a local `.eml` (2 MB max). Message content stays local and is discarded after review.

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
- Existing application state, manual details and CV versions are preserved across re-imports.

## Failure isolation

- A failing provider is reported in the report/source list and never rolls back successful sources.
- HTTP failures are mapped to fixed reasons; raw responses and titles are not logged or stored.
- Rate limits use successful-poll timestamps; failed calls do not advance them.
- Source availability and terms can change; see `PROVIDERS.md` and `docs/discovery-providers.md`.

## Privacy boundaries

- Only fixed codes, bounded numbers, dates and canonical links are stored.
- Original titles, descriptions, company names from aggregators, contacts and raw provider responses are discarded.
- Logs use fixed fields; diagnostics are aggregate-only (see `PRIVACY.md`).

## Planned work

- Verify official docs/permission before adding providers.
- Legitimate authorised alert/mailbox automation (not authenticated scraping).
- Keep provider failure and duplicate/repost acceptance coverage expanding.
