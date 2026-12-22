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
| M2-01 | Provider permission and official documentation audit | blocked | Needs verified current docs/terms before implementation; record in `PROVIDERS.md`/`DECISIONS.md`. |
| M2-02 | Remotive integration | done | Existing public API adapter, seven-hour successful-poll spacing. |
| M2-03 | Add new providers with verified permission | blocked | Do not add authenticated scraping or unverified feeds. |

## Milestone 3 — Alert ingress

| ID | Task | Status | Notes |
|---|---|---|---|
| M3-01 | Local `.eml` link extraction | done | Browser-side parsing, message content discarded after review. |
| M3-02 | Legitimate mailbox/alert automation | blocked | Requires authorised mechanism and private user configuration. |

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

## Milestone 6 — Notifications

| ID | Task | Status | Notes |
|---|---|---|---|
| M6-01 | Optional Telegram notifications | not_started | Disabled by default, mocked in tests, never required for core operation. |

## Milestone 7 — Application preparation

| ID | Task | Status | Notes |
|---|---|---|---|
| M7-01 | Structured profile v2 and archived CV versions | done | Existing implementation. |
| M7-02 | Truthful cover-letter/application checklist support | not_started | No automatic submission. |

## Milestone 8 — Career development

| ID | Task | Status | Notes |
|---|---|---|---|
| M8-01 | Aggregate learnable skill gaps from opportunities | not_started | Separate learnable gaps from hard exclusions. |

## Milestone 9 — Final validation and release

| ID | Task | Status | Notes |
|---|---|---|---|
| M9-01 | Full suite at milestone | done | Latest: 47 files, 1809 passed, 3 skipped (session 6). |
| M9-02 | Migration and backup/restore tests on synthetic DB | done | Existing tests pass; re-run after schema changes. |
| M9-03 | Broader browser/E2E validation | done | Reproducible `npm run test:e2e` (`scripts/e2e-local.mjs`) covers manual conditions, application state, local CV preview/edit/approve/download/history and 375/390/768/1440 px layout with temporary synthetic data; no console/page errors. Dashboard/feedback/availability browser checks recorded in sessions 4-5. |
| M9-04 | Authorised deployment | blocked | Requires explicit user authorisation; no deployment performed. |
