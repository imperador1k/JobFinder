# Known issues

Open defects, limitations and operational risks. Do not hide failing tests or weaken assertions; record evidence and workarounds here.

## KI-01 — Full suite can time out under parallel load

- **Severity:** Medium.
- **Evidence:** During the 2026-12-21 baseline run, `apps/server/src/logging.test.ts` timed out (5000 ms) and `apps/server/src/processes.test.ts` hit `ECONNREFUSED` while the full suite ran. Both files passed in isolation (`51 passed, 3 skipped`). Later full runs passed (session 9 clean reruns: 50 files, 1836 passed, 3 skipped, ~43.1 s and ~45.4 s; session 8: 48 files, 1826 passed, 3 skipped; session 7: 47 files, 1812 passed, 3 skipped). During session 9 one intermediate parallel full run failed in `processes.test.ts` (`ECONNREFUSED`) and `render.test.ts` (90 s timeout under load); both affected files passed in isolation and the next full run passed cleanly. During session 7 an intermediate run failed in `apps/server/src/modules/sources/itjobs/client.test.ts` on its abort/request-count assertion and passed in isolation; session 5 hits included `logging.test.ts`, `processes.test.ts` and `itjobs/client.test.ts` timing (`expected 98.096... to be greater than 100`). During session 10 one intermediate full run failed in `sources/itjobs/client.test.ts` timing (`expected 99.409... to be greater than 100`, isolated 45 passed) and a later one hit `logging.test.ts` timeout plus `processes.test.ts` `ECONNREFUSED` (isolated 51 passed, 3 skipped); full reruns passed cleanly (51 files, 1841 passed, 3 skipped, ~42.5 s and ~47.7 s).
- **Likely cause:** Shared local ports/process startup, rate-limit timing assertions and CPU contention under Vitest parallelism on this workstation.
- **Workaround:** Rerun the affected file(s) or the full suite; do not raise timeouts blindly or weaken assertions.
- **Next step:** Investigate whether a global setup/serialization for process/network/timing tests is appropriate without slowing the suite excessively.

## KI-02 — Local development database predates current migrations (resolved locally)

- **Severity:** Low (local data only; resolved on 2026-12-27).
- **Evidence:** On 2026-12-27 (session 14), with explicit user authorisation and API/worker stopped, a verified pre-migration SQLite snapshot was created under `data/backups/`, `npm run db:migrate` brought `data/jobfinder.db` up to date (including migrations 0009-0012), `npm run db:backup` verified a post-migration snapshot, and `npm run jobs:diagnose` exited 0 (`MATCH_VERSION` 3, 401 opportunities, 0 analysis failures).
- **Impact:** Local `data/jobfinder.db` is now on the current schema. Remote production metrics remain separate (see KI-03).

## KI-03 — Production metrics are unverified

- **Severity:** Medium (decision quality).
- **Evidence:** User-reported production snapshot (414 opportunities, 279 analysed, 134 partial, 1 failed; coverage buckets 9/125/167/112/unknown 1) has not been verified through read-only diagnostics.
- **Impact:** Cannot confirm real-world distribution or recommendation quality after MATCH_VERSION 3.
- **Next step:** After an authorised deployment and migration, run `npm run jobs:diagnose` with the production `DATA_DIR` and compare counts.

## KI-04 — Provider permissions and availability are not continuously verified

- **Severity:** Medium.
- **Evidence:** M2-01 official-source audit (session 11) approved Himalayas only under conditions, and M2-03 added its public API adapter in session 12. Terms, endpoints and rate limits may change; other candidates remain conditional, rejected or unverified.
- **Impact:** Discovery includes Himalayas under ADR-023/024, but coverage remains bounded by a conservative 24-hour refresh and page/status-check limits; other new providers are not approved.
- **Next step:** Recheck official documentation and permission before expanding/changing the adapter or deployment model; keep provider failures isolated and ITJobs paused.

## KI-05 - Browser E2E covers the main local flows only

- **Severity:** Low (scope limitation).
- **Evidence:** `npm run test:e2e` (`scripts/e2e-local.mjs`, sessions 10 and 13) reproducibly covers manual conditions, evaluation/experience/role/text filters, profile availability date editing and persistence in `profile.json` with matching invariance, manual Himalayas link and synthetic `.eml` alert import with canonical `applicationLink` preservation and duplicate ignoring, application state transitions, application checklist ticks, truthful cover-letter generation/download, state history, aggregate learning-plan panel with separate hard-exclusion counts, explicit preference history/restore, local CV preview/edit/update/approve/archive/history/download and 375/390/768/1440 px layout with temporary synthetic data, with no console/page errors. Sessions 4-5 additionally browser-validated dashboard explanations and feedback notes.
- **Impact:** Remaining views (profile/settings fields beyond availability, optional Groq modes, live provider search flows) are not automated; the harness also requires local Chromium (or `CHROMIUM_PATH`) and a free loopback port.
- **Next step:** Extend `scripts/e2e-local.mjs` when UI flows change, using temporary synthetic data only and never real candidate data, live providers or Groq quota.

## KI-06 — Provider/repost edge cases beyond current tests

- **Severity:** Low.
- **Evidence:** Session 2 added provider failure isolation, rate-limit retry, deduplication, manual-state preservation, reopen and repost tests in `store.test.ts`, plus synthetic full-description fixtures in `synthetic-descriptions.test.ts`. Cross-source duplicate detection remains by source + external ID only (reposts with new IDs stay separate by design).
- **Next step:** If duplicate UX becomes a problem, add review-only duplicate hints without silently merging manual state.

## KI-07 — Role mismatch score can still appear high

- **Severity:** Low (mitigated in UI).
- **Evidence:** With a role outside preferences and otherwise ideal details, status is `not_recommended` and numeric score remains 85 because it reflects observed suitability, not preference matching. The card now explicitly explains this with a warning note; score remains visible for consistency.
- **Next step:** Keep the mismatch note visible whenever status is `not_recommended` with score >= 65.

## KI-08 — Dashboard explanation clarity

- **Severity:** Low (resolved 2026-12-21 for card explanations).
- **Evidence:** Card now states score is not probability of hiring, labels exclusions visibly, surfaces blocking "Para confirmar:" questions, and separates evidence/lacunas in structured details; `matchGuidance()` is unit-tested and card rendered at all four viewports without console errors.

## KI-09 — Remote mailbox access not implemented; local `.eml` alert folder and Telegram opt-in exist

- **Severity:** Low.
- **Evidence:** M6-01 implements optional Telegram daily aggregate notifications, disabled by default, privately configured by environment or `DATA_DIR/cv/.env.telegram`, with mocked tests and additive migration 0010 storing only timestamps/attempt counters. M3-02 implements worker-side processing of local `.eml` files dropped into `DATA_DIR/alerts/` (`modules/discovery/alerts.ts`, max 2 MB, max 20/tick), deleting processed/invalid files immediately and storing only controlled vacancy references. Remote IMAP/OAuth mailbox polling is not implemented.
- **Impact:** Core operation and local alert automation work without external mailbox credentials; Telegram requires explicit configuration and a running worker.

## KI-10 — Legacy preference fallback without profile evidence

- **Severity:** Low (semantics).
- **Evidence:** When `evaluate()` is called without an evidence object, preference skills still receive 1.0 so existing no-profile flows remain stable. With an approved profile, preference-only skills receive 0.3.
- **Next step:** Decide whether no-profile flows should always use the lower interest weight once the UI clearly reports that no profile evidence is available.

## KI-11 - Availability date ranges are informational only

- **Severity:** Low (scope limitation).
- **Evidence:** Structured `personal.availabilityRanges` are editable and persisted in profile v2 JSON, but `evaluate()` does not use them; `store.test.ts` asserts that adding ranges leaves matches, scores, review summary and hard exclusions unchanged.
- **Impact:** Date ranges help planning in the profile editor but do not filter or re-rank vacancies, and deliberately cannot override confirmed incompatibilities.
- **Next step:** If future matching uses date ranges (for example against vacancy start dates), add explicit rules and bump `MATCH_VERSION`; never let availability bypass hard exclusions.

## KI-12 - Feedback signals are heuristic and ordering-only

- **Severity:** Low (scope limitation).
- **Evidence:** Feedback is derived on every read from explicit decisions (saved/applied positive, ignored negative) using global role/skills/model/district traits with neutral ties; no schema migration or stored preferences. Hard-excluded items are never learned from or annotated, closed items are not annotated but explicit decisions on them still count as examples, and `incomplete` items receive no signal. Ordering adjustment is bounded to ±10 within strict status tiers.
- **Impact:** Feedback helps sort undecided new vacancies and explain similarities, but cannot change match scores, statuses, coverage, blocking gaps, exclusions or unknown facts, and has no per-vacancy controls yet.
- **Next step:** If richer personalisation is needed, add per-trait controls as ordering-only signals with synthetic tests and another ADR; never let them override exclusions.

## KI-13 - Preference history is explicit snapshots only

- **Severity:** Low (scope limitation).
- **Evidence:** Migration 0009 adds `preference_history`; snapshots are recorded only when an explicit `setPreferences` changes validated preferences (identical saves deduplicate), retained newest-first up to 50 entries, and restored only via an explicit authenticated action. Restore reuses the normal preference update, so hard exclusions, role-mismatch `not_recommended`, blocking gaps/questions and unknown facts remain authoritative; `store.test.ts` and `discovery.test.ts` assert this.
- **Impact:** History is not an autosaved draft/undo log, entries older than 50 are pruned, and history itself never automatically reorders or changes match results.
- **Next step:** If richer preference experimentation is required, preserve explicit save/restore semantics, bounded controlled-field snapshots and ADR-019 safeguards; never feed history directly into matching as hidden rules.

## KI-14 - Telegram notifications are aggregate daily summaries only

- **Severity:** Low (scope limitation).
- **Evidence:** `telegram_state` and the worker send at most one fixed aggregate review summary per Europe/Lisbon day after the configured time, with at most three attempts 15 minutes apart. Only counts and fixed labels are sent; tokens/chat ids stay in private environment or `DATA_DIR/cv/.env.telegram` and never enter SQLite, logs, API responses or the browser. Configuration is read at worker startup.
- **Impact:** Notifications are not real-time or per-vacancy alerts, there is no browser/API settings screen or delivery report, and configuration changes require restarting the worker. If same-day attempts are exhausted, no summary is sent later that day; if the worker is stopped, delivery waits until it runs again while due and attempts remain.
- **Next step:** Extend only with explicit opt-in, aggregate/privacy-safe payloads, private configuration, bounded retries and mocked tests; never expose credentials to the browser or logs.

## KI-15 - Application preparation is deterministic and manual-only

- **Severity:** Low (scope limitation).
- **Evidence:** Migration 0011 adds `application_checklist` (manual ticks only for `listing_reviewed` and `documents_ready`) and `application_state_history` (controlled states/timestamps, recorded only on explicit PATCH state changes). Checklist conditions/CV/applied items derive from match status, approved CV versions and explicit state. Cover-letter drafts are deterministic Portuguese templates grounded only in CV-visible approved profile entries and controlled vacancy facts; they omit contact details, do not claim unevidenced skills, list gaps separately and are never persisted or sent automatically.
- **Impact:** Cover-letter style is fixed (no AI/creative variants), contact details must be added manually by the candidate, only two checklist items are manually tickable, and state history covers explicit PATCH transitions (not the initial `new` state before the first change). No automatic submission or recruiter messaging exists by design.
- **Next step:** Extend only with truthful local facts, explicit user edits, privacy safeguards (no private/non-CV evidence or contact leakage), additive migrations and synthetic tests; never add automatic submission/messaging.

## KI-16 - Learning plan is aggregate deterministic guidance only

- **Severity:** Low (scope limitation).
- **Evidence:** `summarizeSkillGaps()` in `apps/server/src/modules/discovery/gaps.ts` derives controlled top-20 skill gaps on each read from open, non-ignored opportunities in preferred known roles without confirmed exclusions. Only approved matching/profile and public project/experience evidence decides missing skills; no profile returns no learnable gaps. Hard exclusions are reported separately by category and never learned. Topics use a fixed `Estudar e praticar <label>` template with opportunity count and integer share; no migration or storage is added and matching/ranking/feedback/application data are untouched.
- **Impact:** Guidance is aggregate and heuristic without personalised sequencing, course links, proficiency estimates, progress tracking or employment-likelihood claims; hard exclusions and blocking gaps remain authoritative in their own views. Shares are rounded percentages of relevant opportunities, not predictions.
- **Next step:** Extend only with controlled aggregate data, explicit separation from hard exclusions, privacy-safe tests and no hidden matching side effects; never infer candidate skills or guarantees from vacancy counts.

## KI-17 - Himalayas adapter is conservative and bounded

- **Severity:** Low (scope limitation).
- **Evidence:** M2-03 (`himalayas.ts`, `boards.ts`, `feeds.ts`, migration 0012) polls the official public API at most once per successful 24-hour refresh with four search pages, two browse pages and eight tracked-job status checks; descriptions are discarded and excluded from description analysis (`canAnalyse('Himalayas') === false`). Expiry comes from provider `expiryDate`/`410` status or feed-absence checks and is derived on read; an explicit manual reopen clears an elapsed expiry. The optional key is read from server/worker environment or private `DATA_DIR/.env.himalayas` (`/search` reads it per request; the worker reads it at startup).
- **Impact:** Older listings outside the bounded pages/status budget may remain undiscovered or stay open until expiry or manual closure; Himalayas cards rely on title-derived controlled facts without description analysis; key changes need a worker restart or the next manual search.
- **Next step:** Extend only within documented API/terms limits with synthetic mocked tests and privacy assertions; re-audit if API/terms change; never store descriptions/raw responses or expose the key.
