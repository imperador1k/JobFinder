# Tasks

Stable IDs are used across sessions. Status values: `done`, `in_progress`, `next`, `blocked`, `not_started`.

## Milestone 0 — Continuity and verified baseline

| ID | Task | Status | Notes |
|---|---|---|---|
| M0-01 | Establish persistent development documentation set | done | `AGENTS.md`, Copilot instructions, development docs and architecture notes created. |
| M0-02 | Record verified baseline commands and environment | done | Node 24.24.0, build passed, full Vitest suite passes. |
| M0-03 | Record provider matrix and permission status | done | See `PROVIDERS.md` and `docs/discovery-providers.md`. |
| M0-04 | Record deployment, backup and recovery notes | done | See `DEPLOYMENT.md`. |
| M0-05 | Keep local old database untouched pending user intent | done | `jobs:diagnose` only reads; old schema remains unmigrated. |

## Milestone 1 — Recommendation quality

| ID | Task | Status | Notes |
|---|---|---|---|
| M1-01 | Separate blocking and informational gaps | done | Blocking gaps produce `review_required`/`incomplete`; informational gaps lower coverage only. |
| M1-02 | Junior-first ranking and mixed-title handling | done | `juniorBoost`, lower interpretation of Engineer I/II, ambiguous Junior/Senior stays unknown. |
| M1-03 | Read-only privacy-safe matching diagnostics | done | `npm run jobs:diagnose`, supports `-- --json`. |
| M1-04 | Preserve 40 matching acceptance scenarios | done | 36 evaluation + 4 mixed-title extraction tests in `acceptance.test.ts`. |
| M1-05 | Evidence tiers for preference vs project vs professional | done | MATCH_VERSION 3: 1.0 / 0.8 / 0.6 / 0.3 with profile. |
| M1-06 | Exclude disabled-for-matching skills from professional evidence | done | `deriveCandidateMatchingEvidence` filters by `includeInMatching ?? includeInCv`. |
| M1-07 | Role mismatch and unknown location guards | done | Role outside preferences is `not_recommended`; unknown model/district is blocking. |
| M1-08 | Stale-recommendation and profile-update acceptance tests | done | `store.test.ts`: preferences/profile changes recalculate inbox on read; manual state preserved; old rows recalc to v3. |
| M1-09 | Full-description synthetic benchmark fixtures | done | `synthetic-descriptions.test.ts`: Greenhouse/SmartRecruiters-shaped descriptions, mocked fetch, extraction + queue + matching, privacy checks. |
| M1-10 | Improve dashboard explanation visibility | done | Score-not-probability note, mismatch warning, visible excluded and pending summaries, structured evidence/lacunas; browser-validated 375/390/768/1440. |
| M1-11 | Provider failure isolation and duplicate/repost acceptance tests | done | `store.test.ts`: failing provider isolated and retried; duplicate imports preserve manual work/link; closed reopened; reposts kept separate. |

## Milestone 2 — Discovery expansion

| ID | Task | Status | Notes |
|---|---|---|---|
| M2-01 | Provider permission and official documentation audit | done | Official-source audit completed in session 11; see `PROVIDERS.md`, `docs/discovery-providers.md` and ADR-023. Himalayas was the only provider approved for implementation under conditions; Adzuna conditional; We Work Remotely and Landing.Jobs rejected for persistent local storage; others unverified/not ready. Implementation is tracked separately under M2-03. |
| M2-02 | Remotive integration | done | Existing public API adapter, seven-hour successful-poll spacing. |
| M2-03 | Add new providers with verified permission | done | Himalayas-only adapter completed under ADR-023/024: official browse/search/status endpoints; optional private server-side key; bounded daily refresh, request/retry budgets and status checks; only controlled facts and validated API `applicationLink` retained; visible source credit; expiry/closed-job handling preserves manual state; offline synthetic/privacy tests and additive migration 0012. Other providers remain unapproved; ITJobs stays paused. |

## Milestone 3 — Alert ingress

| ID | Task | Status | Notes |
|---|---|---|---|
| M3-01 | Local `.eml` link extraction | done | Browser-side parsing, message content discarded after review; synthetic `.eml` alert extraction is exercised in the local browser E2E (session 13). |
| M3-02 | Legitimate mailbox/alert automation | done | Worker processes local `.eml` files dropped into `DATA_DIR/alerts/` (`modules/discovery/alerts.ts`, max 2 MB, max 20/tick), extracts only supported canonical references via shared `references()`, inserts controlled facts and deletes the original `.eml` files immediately without logging or storing email content. |

## Milestone 4 — Dashboard and reports

| ID | Task | Status | Notes |
|---|---|---|---|
| M4-01 | Daily review summary and stale-analysis visibility | done | `review.ts`, shared `ReviewSummary`/`analysis.stale`, `inbox()` aggregation, dashboard hero/sidebar/report/stale warnings; 3 tests; browser-validated; aggregate counts only. |
| M4-02 | Browser validation at 375/390/768/1440 px | done | Dashboard layout/explanations/review summary validated with local Playwright + synthetic temp data; no console errors. |

## Milestone 5 — Personalisation

| ID | Task | Status | Notes |
|---|---|---|---|
| M5-01 | Editable availability by date range | done | Optional additive `personal.availabilityRanges` in profile v2 JSON (no SQLite migration); shared validation (real dates, non-overlap, max 24); profile editor section; 4 new tests; matching/exclusions invariant; browser-validated 375/390/768/1440. |
| M5-02 | Feedback signals without overriding hard exclusions | done | Derived on read in `feedback.ts` (no migration): saved/applied positive, ignored negative, excluded never learned/annotated; bounded -100..100 similarity, threshold 15; applied only to undecided non-closed non-excluded non-incomplete new items; `rankOpportunity()` keeps strict tiers with ±10 feedback tie-breaker, excluded -100 and `not_recommended` fixed; card/sidebar/report transparency; 3 new tests + store integration; browser-validated 375/390/768/1440. |
| M5-03 | Explicit preference history and restore | done | Additive SQLite `preference_history` via migration 0009 (id, savedAt, validated preferences JSON; max 50). Recorded only on explicit changed `setPreferences`; authenticated GET history + strict POST restore with existing origin guards; restore reuses normal preferences update so exclusions/gaps/unknowns stay authoritative and `MATCH_VERSION` stays 3. Preferences dialog lists versions with explicit restore; 3 new Vitest tests + privacy/E2E coverage; browser-validated 375/390/768/1440. |

## Milestone 6 — Notifications

| ID | Task | Status | Notes |
|---|---|---|---|
| M6-01 | Optional Telegram notifications | done | Disabled by default; private env or `DATA_DIR/cv/.env.telegram` configuration; fixed aggregate daily summary after scheduled Lisbon time; additive `telegram_state` migration 0010 stores only timestamps/attempt counters; atomic daily claim, max 3 retries 15 min apart, worker failure isolation; `npm run telegram:check`; worker/module tests mock `fetch`; no browser/API credential exposure. |

## Milestone 7 — Application preparation

| ID | Task | Status | Notes |
|---|---|---|---|
| M7-01 | Structured profile v2 and archived CV versions | done | Existing implementation. |
| M7-02 | Truthful cover-letter/application checklist support | done | Additive migration 0011 adds `application_state_history` (controlled states/timestamps, recorded only on explicit state changes) and `application_checklist` (manual ticks only for `listing_reviewed`/`documents_ready`); derived checklist covers conditions/CV/applied state with blocked warnings; deterministic Portuguese cover letter grounded only in CV-visible approved profile entries + controlled vacancy facts, with gaps listed, no contact details and no persistence. Authenticated strict routes; UI panel; 10 new Vitest tests + E2E flow; no automatic submission; `MATCH_VERSION` stays 3. |

## Milestone 8 — Career development

| ID | Task | Status | Notes |
|---|---|---|---|
| M8-01 | Aggregate learnable skill gaps from opportunities | done | `summarizeSkillGaps()` in `modules/discovery/gaps.ts` derives on every read from controlled skill codes of open, non-ignored opportunities in preferred known roles without confirmed exclusions (no migration/storage); hard exclusions are counted separately by fixed category and never learned; approved profile/matching evidence (profile skills plus public CV project/experience tags) determines missing gaps; top 20 deterministic labels/topics/counts/share; sidebar aggregate panel with employment-guarantee/no-matching-effect wording; 3 module + 1 store + 1 route tests and four-viewport E2E. |

## Milestone 9 — Final validation and release

| ID | Task | Status | Notes |
|---|---|---|---|
| M9-01 | Full suite at milestone | done | Session 12: 52 files, 1862 passed, 3 skipped. |
| M9-02 | Migration and backup/restore tests on synthetic DB | done | Additive migrations through 0012 verified on synthetic databases, including Himalayas discovery settings and expiry columns; no local/production database migrated. |
| M9-03 | Broader browser/E2E validation | done | Reproducible `npm run test:e2e` (`scripts/e2e-local.mjs`) passed in session 12 for manual conditions, application state, checklist/cover-letter/state history, aggregate learning-plan panel, preference history/restore, CV flows and 375/390/768/1440 px using temporary synthetic data; no console/page errors. Session 13 (`18f15ef`) extended it with evaluation/experience/role/text filters, availability editor persistence/matching invariance, manual Himalayas link and synthetic `.eml` alert import, canonical `applicationLink` preservation and duplicate ignoring. |
| M9-04 | Authorised deployment | done | Authorised deployment completed on 2026-12-27: verified pre- and post-migration SQLite backups, private CV copy, `git pull --ff-only`, `npm ci`, `npm run build`, `npm run db:migrate` (0009-0012), `jobfinder-api.service` and `jobfinder-worker.service` restarted on Node 24.24.0, and `npm run jobs:diagnose` verified (`MATCH_VERSION` 3, 414 opportunities). |
