# Current state

Last verified: 2026-12-27 (session 14, authorised production deployment M9-04, production `jobs:diagnose`, local database backup/migration/diagnostics, M3-02 local `.eml` alert folder automation, KI-01/KI-05 polish; build, full suite and browser E2E passed). This is the concise snapshot; detailed history is in `SESSION_LOG.md`, decisions in `DECISIONS.md`, and backlog in `TASKS.md`.

## Repository and environment

- Branch: `main`.
- Latest feature commit: `18f15ef test: extend local browser E2E coverage for filters, profile dates and link import` (session 13); the previous feature commit `894e2fe feat: Provider permission and official documentation audit` includes M5-03 explicit preference history, M6-01 optional Telegram notifications, M7-02 application preparation, M8-01 aggregate learnable skill gaps, M2-01 provider audit and M2-03 Himalayas integration; a docs-only checkpoint follows on `main`.
- Branch `main` is synced with `origin/main`; working tree is clean. Earlier milestone work is committed and pushed; check `git status` before continuing.
- Node.js 24.24.0 is required (`engines: >=24 <25`).
- Current Windows runtime path: `C:\Users\User\AppData\Local\JobFinder\node-v24.24.0-win-x64\node.exe`.
- System Node on this workstation is v26 and incompatible with the repository engine.
- Stack: TypeScript 7.0.2, Fastify 5, React, Vite 8.4.2, SQLite/better-sqlite3, Drizzle, Zod, Pino, Vitest 5.1.2, Playwright/Chromium, optional Groq and optional Telegram notifications.
- Local `data/jobfinder.db` was backed up (pre-migration verified snapshot and post-migration `npm run db:backup`), migrated cleanly to the current schema (`npm run db:migrate`, including additive migrations 0009-0012) and verified with read-only `npm run jobs:diagnose` (`MATCH_VERSION` 3, 401 opportunities, 0 analysis failures).
- Production deployment (M9-04) was completed by the user on 2026-12-27: verified pre- and post-migration SQLite backups, `git pull --ff-only`, `npm ci`, `npm run build`, `npm run db:migrate`, `jobfinder-api.service` and `jobfinder-worker.service` running on Node 24.24.0, and `npm run jobs:diagnose` verified (`MATCH_VERSION` 3, 414 opportunities: 279 analysed, 134 partial, 1 failed; 18 stretch, 149 incomplete, 247 excluded).

## Product baseline

- Discovery providers: SmartRecruiters (BoschGroup, Devoteam, NatixisInPortugal, AlterSolutions, Devexperts, Eurofins), Greenhouse (Cloudflare, Feedzai, Datadog, PagerDuty, Talkdesk), public Ashby boards (EverAI, Zego, Ashby), Jobicy, Remotive and Himalayas.
- Provider audit/integration (M2-01/M2-03, sessions 11-12): Himalayas is the only new provider approved and integrated, under official API/terms conditions (ADR-023/024). It uses bounded public API polling, optional private server-side key, validated official `applicationLink`, visible source credit, controlled-facts-only storage and expiry/closed-job handling. Adzuna remains conditional; Remote OK, Lever, EURES, Recruitee, Workable, Teamtailor, Personio, enterprise ATS, The Muse and Portuguese/EU portals remain unverified/not ready; We Work Remotely and Landing.Jobs are rejected for persistent storage. ITJobs remains paused.
- Manual and automated local alert ingress: direct listing links, local `.eml` alert link extraction in the browser, and worker-side processing of local `.eml` files dropped into `DATA_DIR/alerts/` (`modules/discovery/alerts.ts`, max 2 MB, max 20/tick), which extracts only supported links via shared `references()` and deletes the original `.eml` files immediately without logging or storing email content.
- Description analysis: persistent queue in the worker for SmartRecruiters, Greenhouse, public Ashby and Jobicy; only controlled codes and bounded numbers are stored.
- Candidate profile: structured profile v2 at `data/cv/profile.json` is the source of truth; legacy migration is supported without inventing facts. Optional structured availability date ranges are edited in "O meu CV" and persisted additively in the same JSON file.
- CV workflow: offline Chromium PDF rendering, deterministic local selection, optional Groq selection/assisted writing, archived CV versions with status.
- Application preparation: per-vacancy manual checklist (derived conditions/CV/applied state plus explicit manual ticks for listing review and documents), status history recorded on explicit state changes, and deterministic truthful Portuguese cover-letter drafts grounded only in CV-visible approved profile entries and controlled vacancy facts. Drafts are not persisted, include no contact details and nothing is submitted automatically.
- Learning plan: `Inbox.skillGaps` is derived on every read from controlled skill codes of open, non-ignored opportunities in preferred known roles without confirmed exclusions. It lists up to 20 learnable skill gaps against approved profile/matching evidence (profile skills plus public CV project/experience tags), with deterministic labels/topics, opportunity counts and integer shares. Hard-confirmed exclusions are reported separately by fixed category and never contribute learnable gaps. Without an approved profile, no learnable gaps are invented. No storage, migration or matching/ranking change.
- Local browser E2E: `npm run test:e2e` builds the apps, seeds a temporary synthetic SQLite database and profile v2, serves the built web bundle from the local API, exercises manual details, evaluation/experience/role/text filters, profile availability date editing and persistence with matching invariance, manual Himalayas link and synthetic `.eml` alert import with canonical `applicationLink` preservation and duplicate ignoring, application state, application checklist/cover-letter/state history, aggregate skill-gap panel, explicit preference history/restore and CV flows in Chromium, and checks 375/390/768/1440 px; no real data, external providers or Groq.
- Dashboard: "Para mim" combines confirmed best matches and promising review-needed roles; filters, manual condition editing, CV history, application state and the manual application panel (checklist, cover-letter draft, state history) are present. The hero, sidebar and report panel show an aggregate daily review summary and stale-analysis visibility; the sidebar includes the collapsible aggregate learning-plan panel with separate confirmed-exclusion counts. Cards and the sidebar/report show feedback ordering notes derived from the candidate's own decisions, only adjusting order.
- Preference history: explicit preference saves are versioned in SQLite (newest 50 validated snapshots) and can be restored from the Preferences dialog; restoring runs the normal preference update so hard exclusions, blocking gaps and unknown facts still decide match results. History itself never affects matching or ordering automatically.
- Optional integrations: Groq is explicit opt-in and budgeted; optional Telegram daily aggregate notifications are implemented, disabled by default, privately configured by environment or `DATA_DIR/cv/.env.telegram`, tested with mocked `fetch` and never expose credentials to the browser/API. Himalayas works without an API key; its optional key is read from server/worker environment or private `DATA_DIR/.env.himalayas` and never stored/exposed. ITJobs importer remains paused.
- Access: API binds only to `127.0.0.1`; requests require the allowed Tailscale login, permitted host, and origin validation for writes.
- Diagnostics: `npm run jobs:diagnose` is read-only, privacy-safe and supports `-- --json`.

## Repository map

- `apps/server`: Fastify API, worker, database schema/migrations, discovery adapters, fact extraction, matching, aggregate skill-gap derivation, analysis queue, CV generation and diagnostics.
- `apps/web`: React/Vite dashboard, filters, profile editor, link/email import, CV history, application state/preparation (checklist, cover letter, state history) and aggregate learning-plan panel.
- `packages/shared`: Zod schemas and domain contracts (profile v2, discovery details, preferences, match, application checklist/history, cover-letter draft, skill-gap summary).
- `scripts`, `templates`, `deploy`: local start/dev orchestration, synthetic-data browser E2E (`scripts/e2e-local.mjs`), example/CV templates and backup service templates.
- `docs/architecture`: overview, matching, discovery and privacy design.
- `docs/development`: plan, state, tasks, session log, decisions, known issues, tests, providers, deployment and next-session notes.

## Useful commands

Set Node 24 first on Windows:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

- `npm test`: compile and run the full Vitest suite.
- `npm run build`: type-check and build the production web bundle.
- `npm run test:e2e`: build and run the synthetic-data local browser E2E check (requires local Chromium and a free port; default 4311, override with `E2E_PORT`).
- `npm run jobs:diagnose`: read-only privacy-safe diagnosis (`-- --json` supported).
- `npm run db:migrate`: apply migrations only when the API/worker are stopped and the user intends it.
- `npm run db:backup`: create and verify a SQLite backup.
- `npm run telegram:check`: validate optional Telegram configuration and send one fixed test message.

## Matching state (MATCH_VERSION 3)

- Matching is derived from stored details on every read. Algorithm changes need no database migration.
- 40 acceptance scenarios are preserved in `apps/server/src/modules/discovery/acceptance.test.ts` (36 evaluation + 4 mixed-title extraction).
- Blocking gaps: unknown role, unknown seniority, unknown mandatory experience, unknown work model, missing office district for hybrid/on-site roles, remote hiring in Portugal unconfirmed.
  - They produce `review_required` when a score exists, or `incomplete` when facts are insufficient.
  - They are not exclusions; they keep the vacancy out of confirmed best matches.
- Informational gaps: salary/pay/minimum, hours, schedule, contract and finalist preference.
  - They lower coverage and add questions, but never remove a suitable junior role from best matches.
- Confirmed exclusions:
  - senior/leadership seniority;
  - mandatory 4+ years of professional experience;
  - unpaid work;
  - confirmed below-minimum pay;
  - mandatory rotating shifts, night work or regular on-call;
  - work model outside preferences;
  - remote not allowed from Portugal;
  - office district outside preferred districts;
  - confirmed refusal of finalists.
- Mid-level seniority is `stretch`, never best. Unknown seniority is `review_required`.
- Junior-first ranking adds a small boost for internship/trainee/entry/graduate/associate/engineer I/level 1/junior.
- Evidence tiers with an approved profile:
  - professional use: 1.0;
  - profile skill evidence: 0.8;
  - public project/experience evidence: 0.6;
  - preference-only interest: 0.3.
- Preference-only skills never outrank project or professional evidence. Reasons distinguish evidence from preference-only interest.
- Without any profile evidence object, legacy preference weight 1.0 remains for no-profile flows.
- `deriveCandidateMatchingEvidence` counts professional evidence only for skills enabled for matching (`includeInMatching ?? includeInCv`).
- A confirmed role outside preferences is `not_recommended` even if its numeric score is high; it remains inspectable and is not excluded.
- Scores are normalised over observed criteria only, require a known role and at least 60% coverage, and are hidden on exclusions.
- Scores are not probabilities. Thresholds: `recommended` >= 85 with coverage >= 80%; `good_match` >= 65.
- `technicalRelevance` normalises role 40 + skills 60 over observed technical signals; `technicalCoverage` reports observed signal coverage.
- `MATCH_VERSION` is 3; `jobs:diagnose` reports the active version.

## Earlier milestone verification additions

- Milestone 1: recalc/manual-preservation/provider-resilience tests in `store.test.ts`, synthetic description fixtures in `synthetic-descriptions.test.ts`, guidance tests in `search.test.ts`, and four-viewport browser explanation validation.
- Milestone 4: `review.ts` stale predicate and aggregate `summarizeReview()`, shared `publishedToday()`/`isPromisingForMe()`, aggregate-only review/stale dashboard UI, `review.test.ts`.
- Milestone 5: M5-01 availability ranges in profile v2 JSON with matching-invariant tests and browser editor check; M5-02 read-derived feedback ordering bounded to ±10 in `search.ts` with no score/status effect; M5-03 migration 0009 `preference_history` in store/routes/Preferences dialog with explicit normal-rule restore and four-viewport E2E.
- Milestone 6: M6-01 disabled-by-default Telegram in `modules/notifications/telegram.ts`, private env/file config, aggregate fixed payload, migration 0010 `telegram_state`, bounded retries, worker isolation and `npm run telegram:check`; module and worker tests mock `fetch`.

## Milestone 7 verification additions

- Additive migration `0011_application_tracking.sql` creates `application_state_history` (`id`, `opportunity_key` FK cascade, controlled `state`, `changed_at`, index, check) and `application_checklist` (`opportunity_key`, controlled `item`, `checked_at`, composite primary key, check). Only controlled codes, keys and timestamps are stored.
- Shared strict contracts add `APPLICATION_MANUAL_CHECKS`, `APPLICATION_CHECKLIST_IDS`, `ApplicationChecklistEntry`, `ApplicationStateHistoryEntry`, `CoverLetterDraft` and optional `Opportunity.checklist` / `stateHistory`.
- `buildApplicationChecklist()` derives `conditions` (done only for confirmed compatible `recommended`/`good_match` without exclusions or closed warning; blocked for exclusions or closed vacancies; `stretch`, `review_required`, `incomplete` and `not_recommended` stay unchecked and unblocked), `cv` (approved archived version), `applied` (`state === 'applied'`) and explicit manual ticks for `listing_reviewed` and `documents_ready`. `PATCH /api/v1/discovery/checklist` accepts strict `{ ref, item, done }` with existing auth/origin guards; `PATCH /api/v1/discovery/item` appends an `application_state_history` row only when state actually changes; `inbox()` exposes newest-first history and the checklist. Manual ticks and history never alter matching, feedback or `MATCH_VERSION` (stays 3).
- `buildCoverLetter()` produces a deterministic Portuguese draft grounded only in controlled vacancy facts and CV-visible approved profile entries (skills with `includeInCv`, public projects/experience with `includeInCv`), uses accurate category wording, cites only evidenced skills, lists unevidenced vacancy skills as gaps, omits contact details/private entries/original descriptions and is never persisted. `POST /api/v1/discovery/cover-letter` requires strict `{ ref }`: unknown vacancy 404, missing/invalid profile or unknown role 422 with fixed messages; the profile file remains unchanged.
- Web card panel adds the manual checklist with explicit toggles and blocked warning, cover-letter generation/edit/copy/download `.txt` with evidenced skills, gaps and manual-review/no-submission wording, and newest-first state history.
- Tests: `application.test.ts` (2 tests), `cover-letter.test.ts` (4 tests), `store.test.ts` (+2), `discovery.test.ts` (+2), `privacy.test.ts` table/column assertions; E2E adds checklist tick persistence, cover-letter generation/download/profile immutability and state history across reload plus four-viewport checklist checks.

## Milestone 8 verification additions

- Shared strict contracts in `packages/shared/src/discovery.ts`: `HARD_EXCLUSION_CATEGORIES`, `HardExclusionCategory`, `learnableSkillGapSchema`/`LearnableSkillGap`, `hardExclusionCountSchema`/`HardExclusionCount`, `skillGapsSummarySchema`/`SkillGapsSummary` and `Inbox.skillGaps`.
- `apps/server/src/modules/discovery/gaps.ts` exports `summarizeSkillGaps(items, preferences, evidence)` and `LEARNABLE_GAP_LIMIT = 20`. It is derived on every `inbox()` read after feedback: relevant opportunities are open (`!closedAt`), not ignored, not excluded and without `match.exclusions`, with a known role included in `preferences.roles`. Hard-excluded opportunities (all stored items with excluded status or exclusions) are counted separately by category (`SENIORITY`, `EXPERIENCE`, `UNPAID`, `PAY`, `SCHEDULE`, `WORK_MODEL`, `LOCATION`, `FINALISTS`, `OTHER`) and never contribute learnable gaps.
- With an approved profile, evidenced skills are matching profile skill tags (`evidence.skills`) plus public CV project/experience tags (`evidence.projectSkills`); missing controlled `details.skills` are aggregated across relevant opportunities, sorted by count descending then skill code, capped at 20, with deterministic `techLabel()` label, `topic` = `Estudar e praticar <label>` and integer `share` percentage. Without evidence, `profileAvailable` is false and `learnable` stays empty.
- No migration, persisted table, profile change or matching/ranking/feedback/application effect; `evaluate()` and `MATCH_VERSION = 3` are untouched, and the 40 acceptance scenarios are unchanged.
- Web sidebar adds a collapsible "PLANO DE APRENDIZAGEM" panel showing aggregate theme counts/percentages, separate confirmed hard-exclusion counts by category, profile-unavailable prompt, and explicit wording that it only suggests study topics, is not a guarantee of employment and does not change scores or exclusions.
- Tests: `gaps.test.ts` (3 tests: relevant/hard-exclusion separation, profile/project evidence and no-profile behavior, bounded deterministic ordering), `store.test.ts` (+1: on-read aggregation and ignore/state change without altering matches or storing profile data), `discovery.test.ts` (+1: aggregate-only schema, no-store, profile grounding, no personal fields in response/logs/DB); E2E adds learning-plan assertions before/after ignoring a vacancy and four-viewport gap/exclusion layout checks.

## Milestone 2-03 verification additions

- `apps/server/src/modules/discovery/himalayas.ts` implements optional server-side API-key loading, documented search/browse/status endpoints, bounded retry/backoff and strict endpoint/ID validation. `feeds.ts` discards descriptions, company marketing fields and raw payloads; it retains controlled role/seniority/workload/location facts, dates and the validated official `applicationLink`.
- `boards.ts` merges bounded search/browse results, checks up to eight tracked jobs missing from those pages, and marks confirmed closed/not-found jobs without replacing user corrections. Successful provider refreshes are spaced at least 24 hours apart; expired listings are excluded and migration 0012 adds only `himalayas_checked` and `expires_at`.
- The dashboard gives visible Himalayas source credit; Apply links preserve the validated API `applicationLink`. Tests use synthetic fixtures and mocked fetch, including rate limits, API-key privacy, feed failure isolation, expiry and manual-state preservation.

## Verification in session 10

- Targeted: `gaps.test.ts`, `store.test.ts`, `discovery.test.ts`, `acceptance.test.ts` passed (4 files, 79 tests).
- `npm run build`: passed; 140 modules, JS 415.70 kB (124.81 kB gzip), CSS 8.98 kB (2.68 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed; synthetic browser flows include manual details, application state, application checklist/cover-letter/state history, learning-plan aggregation before/after ignoring a vacancy (Docker theme, separate unpaid exclusion, no hard-excluded Kubernetes gap), preference history/restore and CV preview/approve/download at 375/390/768/1440 px with no console/page errors and matching document width.
- Full `npm test -- --reporter=dot`: passed cleanly twice (51 files, 1841 passed, 3 skipped; ~42.5 s and ~47.7 s). Two intermediate full runs hit known KI-01 flakes: first `sources/itjobs/client.test.ts` timing (`expected 99.409... to be greater than 100`, isolated 45 passed), then `logging.test.ts` timeout and `processes.test.ts` `ECONNREFUSED` (isolated 51 passed, 3 skipped); reruns passed cleanly. No tests were removed, skipped or weakened.
- `git diff --check`: clean.
- No commits, pushes, merges or deployments were performed; migrations 0009, 0010 and 0011 were exercised only on temporary synthetic databases, leaving local old `data/jobfinder.db` untouched.

## Verification in session 11 (M2-01 provider audit)

- Documentation-only audit: official provider documentation and terms were fetched read-only on 2026-12-26; no provider API credentials/quota, job import, Groq/Telegram call or production access was used.
- `git diff --check`: clean after the documentation patch.
- No source or test files changed, so build, Vitest and browser E2E were not rerun; latest code verification remains session 10 (51 files, 1841 passed, 3 skipped; build and E2E passed).
- No commit, push, merge, deployment or migration was performed; local old `data/jobfinder.db` remains untouched.

## Verification in session 12 (M2-03 integration)

- Focused Himalayas/provider/store/route/privacy/migration/application checks: 9 files, 136 passed.
- `npm run build`: passed; TypeScript compilation and production web bundle (140 modules).
- Full `npm test -- --reporter=dot`: passed; 52 files, 1862 passed, 3 skipped (~43.6 s); an earlier session 12 run with `--maxWorkers=2` passed with the same counts.
- `npm run test:e2e`: passed using temporary synthetic data; manual/application/CV/preferences/learning-plan flows and 375/390/768/1440 px layouts; no console/page errors.
- Implementation committed and pushed to `origin/main` as `894e2fe`, followed by a docs-only checkpoint; no production access, provider credential/quota use, old local DB migration or deployment.
- `git diff --check`: passed after the final documentation updates.

## Verification in session 13 (browser E2E coverage extension)

- `npm run test:e2e`: passed using temporary synthetic data; original flows plus new assertions for evaluation/experience/role/text filters, availability date editor persistence in `profile.json` with unchanged match statuses/scores and preferences, manual Himalayas link plus synthetic `.eml` alert import preserving canonical `applicationLink`, duplicate import ignoring and the four viewports with no console/page errors.
- `npm run build` (run by E2E): passed; TypeScript compilation and production web bundle (140 modules).
- `npm test -- --reporter=dot`: passed; 52 files, 1862 passed, 3 skipped (~52.0 s).
- Commit `18f15ef`; no production access, live provider credentials/quota, old local DB migration or deployment.
- `git diff --check`: passed after the final documentation updates.

## Known limitations and blocked work

- Full suite occasionally times out under parallel load in `logging.test.ts`, `processes.test.ts`, `render.test.ts` or `sources/itjobs/client.test.ts`; affected files pass in isolation (see `KNOWN_ISSUES.md` KI-01).
- Production metrics and `MATCH_VERSION` 3 diagnosis were verified on 2026-12-27 via read-only `npm run jobs:diagnose` (414 opportunities, 279 analysed, 134 partial, 1 failed). Local `data/jobfinder.db` is also migrated and diagnosed (401 opportunities, 0 analysis failures, `MATCH_VERSION` 3).
- Himalayas refresh is deliberately bounded to four search pages, two browse pages and eight per-job status checks per successful daily refresh, so older listings outside that window may not be discovered. All other new providers remain blocked/unverified or rejected.
- Mailbox automation beyond local `.eml` browser extraction and the local `DATA_DIR/alerts/` drop folder (such as remote IMAP/OAuth) is not implemented; core operation does not depend on remote mailbox access.
- Browser E2E covers manual details, evaluation/experience/role/text filters, profile availability editor persistence with matching invariance, manual Himalayas link and synthetic `.eml` alert import, application state, application checklist/cover-letter/state history, learning-plan aggregate panel, preference history/restore, CV preview/archive/download and the four required viewports; remaining gaps include the full profile/settings fields beyond availability, optional Groq modes and live provider search flows (see `KNOWN_ISSUES.md` KI-05).
- The local browser E2E requires a locally installed Playwright Chromium (or `CHROMIUM_PATH`) and a free loopback port.
- Feedback signals are heuristic, derived on read and limited to role/skills/model/district from explicit decisions; they never change scores, statuses or exclusions (see `KNOWN_ISSUES.md` KI-12).
- Preference history keeps only the newest 50 explicit preference snapshots; it is not an autosaved draft log and has no automatic matching/ordering effect (see `KNOWN_ISSUES.md` KI-13).
- Legacy no-profile preference fallback remains 1.0 by design; review in a later matching increment if desired.
- Telegram notifications are optional aggregate daily summaries only, read configuration at worker startup and have no browser UI or real-time/per-vacancy alerts (see `KNOWN_ISSUES.md` KI-14). Remote mailbox automation (IMAP/OAuth) is not implemented; local `.eml` extraction in the browser and `DATA_DIR/alerts/` worker ingestion cover local alert files without credentials (see `KNOWN_ISSUES.md` KI-09).
- Cover-letter drafts are deterministic local template text without AI variants or automatic contact insertion; only two checklist items are manually tickable and state history records explicit PATCH transitions (see `KNOWN_ISSUES.md` KI-15).
- The learning plan is an aggregate deterministic heuristic without personalised sequencing, course links or progress tracking; it never affects matching or rankings (see `KNOWN_ISSUES.md` KI-16).

## Immediate next priority

All planned milestones (M0 through M9, including M9-04 authorised production deployment on 2026-12-27) are complete.

1. No implementation or deployment task remains open in `TASKS.md`.
2. Future provider additions require a new official audit/ADR; keep ITJobs paused.
3. Do not add another provider without a new official audit. Future personalisation/application/learning changes must stay explicit/ordering/aggregate-only as applicable and never bypass hard exclusions, blocking gaps or unknown facts.

## Non-negotiable reminders

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local database without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.
- Never store or expose personal data, secrets, original descriptions or raw provider responses.
