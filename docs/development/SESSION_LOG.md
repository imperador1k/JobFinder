# Session log

Append-only history. Add newest entries at the end. Never rewrite past entries.

## 2026-12-21 — Session 1: JobFinder 3.0 continuity and matching v3

### Starting point

- Branch `main`, commit `3c35a41 feat: surface promising junior roles and add Remotive discovery`; working tree clean.
- Local runtime Node.js 24.24.0. System Node 26 is incompatible with `engines` (`>=24 <25`).
- Local `data/jobfinder.db` predates current migrations and was not migrated or modified.
- No production access, deployment, commit, push or merge performed.

### Work completed

- Verified existing architecture, matching, discovery providers, worker queue, profile v2, schema/migrations and privacy controls.
- Created persistent development documentation (`AGENTS.md`, `.github/copilot-instructions.md`, `docs/development/` and `docs/architecture/`).
- Incremented matching interpretation to `MATCH_VERSION = 3`:
  - Preference-only skills with an approved profile now score 0.3, below project evidence (0.6), profile evidence (0.8) and professional evidence (1.0).
  - Reasons distinguish skills with evidence from skills supported only by preference.
  - `deriveCandidateMatchingEvidence` only counts professional evidence for skills enabled for matching.
  - Confirmed role outside preferences becomes `not_recommended` even with a high numeric score.
  - Unknown work model and missing office district for hybrid/on-site roles now block confirmation (`review_required`) instead of producing a best match.
- Expanded `acceptance.test.ts` to 40 scenarios (36 evaluation + 4 mixed-title extraction) covering evidence tiers, blocking vs informational gaps, role mismatch, location, contract, pay, schedule, technical relevance and incomplete data.
- Added a candidate evidence test for skills disabled from matching.

### Verification

- Initial full suite before changes: 2 flaky timeout failures (`logging.test.ts`, `processes.test.ts`) under parallel load; rerun in isolation passed (51 passed, 3 skipped).
- Targeted tests after changes: 4 files, 70 passed.
- `npm run build`: passed (139 modules, JS 397.94 kB / 120.04 kB gzip).
- Final full `npm test`: 43 files, 1785 passed, 3 skipped.
- `git diff --check`: clean.

### Decisions

- Unknown work model and unknown office district for hybrid/on-site roles are blocking confirmation gaps, not exclusions and not best-match facts.
- Preference-only skills are interests, not evidence; legacy behavior without any profile evidence remains unchanged to avoid breaking existing no-profile flows.
- Role mismatch is not a hard exclusion, but never a recommendation.

### Open items

- Stale-recommendation/profile-update tests through `inbox`.
- Synthetic full-description fixtures and provider-failure isolation acceptance tests.
- Dashboard explanation polish and browser validation at 375/390/768/1440 px.
- Production metrics remain unverified; authorised deployment and migration are pending user action.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Start with M1-08 (stale-recommendation/profile-update acceptance tests), then M1-09/M1-10. Do not touch production, commit, push or deploy without explicit authorisation.
## 2026-12-21 — Session 2: Milestone 1 acceptance, resilience and dashboard explanations

### Starting point

- Continued from session 1 uncommitted matching v3 changes and newly created persistent docs.
- No commit, push, merge, deployment or production access.

### Work completed

- Added `apps/server/src/modules/discovery/store.test.ts`:
  - preference changes and profile evidence changes recalculate matches immediately on `inbox()` read without a migration;
  - manual decisions/details survive preference changes and duplicate imports;
  - pre-v3 stored rows recalculate to `review_required` or `not_recommended`;
  - provider failure isolation keeps successful sources, does not advance the failed feed's rate-limit timestamp and retries successfully later;
  - repeated imports deduplicate, preserve manual state/details, keep longer user-provided smart-recruiter links, reopen closed listings and keep reposts with new IDs separate.
- Added `apps/server/src/modules/discovery/synthetic-descriptions.test.ts`:
  - Greenhouse-shaped synthetic full description fetches through mocked `fetch`, extracts skills/optional experience, merges through queue and reaches `good_match`; privacy markers never appear in stored rows;
  - SmartRecruiters-shaped mandatory 5-year description excludes with hard experience incompatibility;
  - missing experience facts remain unknown and block confirmation (`review_required`);
  - preferred-only years remain preferred and never become mandatory;
  - title facts combine with description hints.
- Updated dashboard explanation presentation:
  - `matchGuidance()` helper in `apps/web/src/search.ts` + unit tests;
  - `apps/web/src/App.tsx` card shows score-not-probability note, mismatch warning, visible "Excluída:" label, visible blocking "Para confirmar:" summary, and structured "Evidência e critérios avaliados" / "Lacunas que impedem confirmação" / "Pontos a confirmar" lists;
  - `apps/web/src/styles.css` styles for headings/lists/warnings/pending summary.
- Browser validation with local Playwright + Chromium against a temporary synthetic `DATA_DIR` (API 4310 + Vite 5173):
  - 375×812, 390×844, 768×1024, 1440×900;
  - 5 synthetic cards rendered after selecting all roles/filters;
  - document width matched viewport at every size; no console or page errors;
  - evidence heading, probability note, blocking heading/note, pending summary, excluded label and mismatch note present;
  - mobile horizontal nav scroll is intentional and contained.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md`, `KNOWN_ISSUES.md`, `TEST_REPORT.md`, `DECISIONS.md` (ADR-013/014), `NEXT_SESSION.md` and `MASTER_PLAN.md` status.

### Verification

- Targeted store + synthetic description tests: 2 files, 11 passed.
- Targeted web search/guidance tests: 1 file, 12 passed.
- `npm run build`: passed; 139 modules, JS 399.11 kB (120.35 kB gzip), CSS 7.28 kB (2.34 kB gzip).
- Full `npm test -- --reporter=dot`: passed; 45 files, 1797 passed, 3 skipped (~46.3 s).
- `git diff --check`: clean.

### Decisions

- UI explanations clarify scores and gaps without changing MATCH_VERSION or matching scores (ADR-013).
- End-to-end acceptance fixtures use temporary SQLite and mocked fetch only (ADR-014).

### Open items

- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics remain unverified until authorised deployment/migration.
- Broader browser E2E flows (profile edit, manual details, application state, CV) not automated yet.
- Local old `data/jobfinder.db` remains untouched/unmigrated.

### Next session

Milestone 1 is complete. Start with M4-01 (daily review summary and stale-analysis visibility, aggregate/privacy-safe) or M5-01 (editable availability by date range), then M2-01 once official provider docs/permission are verified. Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-21 - Session 3: Milestone 4-01 daily review summary and stale-analysis visibility

### Starting point

- Continued from committed baseline `b95a96b document JobFinder 3.0 baseline and refine matching evidence`.
- Read-only inspection of `store.ts`, `analysis-queue.ts`, shared discovery types, `diagnose.ts`, dashboard `App.tsx`/`search.ts` and existing tests.
- No commit, push, merge, deployment or production access.

### Work completed

- Added `apps/server/src/modules/discovery/review.ts`:
  - `isStaleAnalysis(status, extractorVersion, factsVersion)` flags completed analyses (`analysed`, `partial`, `manual_review`) from an extractor older than `FACTS_VERSION`;
  - `summarizeReview(items, preferences, analysis, now)` computes aggregate-only daily review counts: active new, new today (Lisbon calendar day via shared helper), confirmed/recommended/good_match, promising, review_required, incomplete, stale analyses, queue totals, failed/unavailable/manual-review counts.
- Extended `packages/shared/src/discovery.ts`:
  - added `ReviewSummary`, `Inbox.review`, per-item `analysis.stale`;
  - moved `publishedToday()` and `isPromisingForMe()` to shared; `apps/web/src/search.ts` re-exports them to preserve existing imports.
- Updated `store.ts` `inbox()` to derive stale flags and `review` on every read without a schema migration.
- Updated dashboard:
  - hero daily summary from server review counts plus stale/queue/failed flags;
  - sidebar stale-analysis count, warning and renamed "Reanalisar incompletas ou desatualizadas" action (existing endpoint already requeues older extractor versions);
  - report panel "Revisão diária" block with active/today, confirmed split, pending/incomplete, promising, stale, queue and failure/manual-review counts;
  - card warning "Análise desatualizada" when `analysis.stale` is true;
  - CSS for review flags and report headings.
- Added `apps/server/src/modules/discovery/review.test.ts` (3 tests): summary math/filters, stale predicate status/version matrix, and `inbox()` privacy check with candidate secret markers.
- Browser-validated with local Playwright + Chromium against temporary synthetic `DATA_DIR` (API 4310 + Vite 5173):
  - 375x812, 390x844, 768x1024, 1440x900;
  - 5 synthetic cards rendered, document width matched viewport at every size, no console or page errors;
  - hero review text, stale/queue flags, report heading/counts and stale card warning present;
  - mobile nav horizontal scroll remains intentional.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md`, `DECISIONS.md` (ADR-015) and `MASTER_PLAN.md`.

### Verification

- Targeted tests: 8 files, 61 passed; review/diagnose/discovery route 3 files, 24 passed.
- `npm run build`: passed; 139 modules, JS 400.68 kB (120.80 kB gzip), CSS 7.40 kB (2.37 kB gzip).
- Full `npm test -- --reporter=dot`: passed; 46 files, 1800 passed, 3 skipped (~44.2 s).
- `git diff --check`: clean.

### Decisions

- Daily review summary is aggregate-only and derived on read; no private fields in review output (ADR-015).
- Stale is defined by completed analysis with `extractorVersion < FACTS_VERSION`; missing queue rows are not stale.

### Open items

- M5-01 editable availability by date range is next.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics remain unverified until authorised deployment/migration.
- Broader browser E2E flows (profile edit, manual details, application state, CV) not automated yet.
- Local old `data/jobfinder.db` remains untouched/unmigrated.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Start with M5-01 (editable availability by date range). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-21 - Session 4: M5-01 editable availability by date range

### Starting point

- Continued from uncommitted M4-01 work on branch `main` (latest commit `b95a96b`).
- Inspected shared candidate/profile schemas, profile route and tests, profile editor UI, matching rules and database migration setup.
- No commit, push, merge, deployment or production access.

### Work completed

- Extended `packages/shared/src/candidate.ts`:
  - added optional `personal.availabilityRanges` (max 24) using `availabilityRangeSchema` with `id`, inclusive ISO `start`/`end`, `kind` (`available`, `limited`, `unavailable`) and optional short note;
  - validation rejects invalid calendar dates, reversed ranges, overlaps, duplicate ids and unknown kinds; existing profiles without the field parse unchanged (no default inserted);
  - added `AVAILABILITY_KINDS`, `AVAILABILITY_KIND_LABELS` and pure `availabilityForDate()` inclusive lookup helper.
- Updated `apps/web/src/Resume.tsx`: new "Disponibilidade por datas" editor with date inputs, state selector, optional note, remove/add controls, current Lisbon-date status, error highlighting and a clear privacy/matching hint; kept `personal.availability` as the short CV line. Added a discoverability note in `forms.tsx`.
- No SQLite migration: profile remains JSON at `data/cv/profile.json` with an optional additive field; CV template, Groq payloads and matching untouched.
- Tests added:
  - `candidate.test.ts` (+1): schema, helper, backwards compatibility, invalid cases and matching-evidence invariance;
  - `profile.test.ts` (+2): existing profile file preservation, ranges saved/read back, invalid/overlapping rejection without echoing private notes to responses or logs;
  - `store.test.ts` (+1): availability ranges leave matches, scores, review summary and hard exclusions unchanged.
- Browser-validated with local Playwright + Chromium against temporary synthetic `DATA_DIR` (API 4310 + Vite 5173):
  - 375x812, 390x844, 768x1024, 1440x900;
  - dialog inside viewport, document width matched viewport, no console or page errors;
  - availability heading, privacy hint, today status and all fields present;
  - overlap validation message shown on save, then corrected dates saved successfully and persisted both ranges while preserving `personal.availability`.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-11), `DECISIONS.md` (ADR-016), `MASTER_PLAN.md`, `PRIVACY.md` and `MATCHING.md`.

### Verification

- Targeted tests: 3 files, 18 passed (including 4 new tests).
- `npm run build`: passed; 139 modules, JS 404.45 kB (121.83 kB gzip), CSS 7.40 kB (2.37 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- Full `npm test -- --reporter=dot`: passed; 46 files, 1804 passed, 3 skipped (~44.7 s).
- `git diff --check`: clean.

### Decisions

- Availability date ranges are additive private profile data in JSON; no SQLite migration (ADR-016).
- Availability ranges never change matching, scores, review summary or hard exclusions; `MATCH_VERSION` stays 3.

### Open items

- M5-02 feedback signals without overriding hard exclusions is next.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics remain unverified until authorised deployment/migration.
- Broader browser E2E flows (manual details, application state, CV) still to automate.
- Local old `data/jobfinder.db` remains untouched/unmigrated.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Start with M5-02 (feedback signals without overriding hard exclusions). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-21 - Session 5: M5-02 feedback signals without overriding exclusions

### Starting point

- Continued on branch `main` from commit `a2677d9 feat: add editable availability date ranges`.
- Verified clean working tree, inspected discovery store/review/match, shared contracts, dashboard ranking/cards/sidebar/report and existing tests.
- No commit, push, merge, deployment, production access or migration was performed.

### Work completed

- Extended `packages/shared/src/discovery.ts` with `FeedbackSignal { score, reason }`, `FeedbackSummary { positive, negative, active }`, optional `Opportunity.feedback` and `Inbox.feedback`.
- Added `apps/server/src/modules/discovery/feedback.ts`:
  - derives feedback on every read from explicit decisions (saved weight 1, applied weight 2 positive; ignored weight 1 negative), with no schema migration or new stored data;
  - learns only controlled role/skills/model/district traits from non-hard-excluded items; ties stay neutral;
  - computes a bounded -100..100 similarity score (role ±40, skills ±40 weighted by vacancy skill fraction, model ±10, district ±5) and surfaces it only at |score| >= 15 with a fixed ordering-only reason;
  - annotates only undecided `new`, non-closed, non-excluded, non-incomplete items; `review_required` keeps its status/questions; excluded items are never examples or annotated; summary exposes only counts and `active`.
- Integrated `applyFeedback()` in `store.ts` `inbox()` before returning items/review summary. Match objects, scores, exclusions, blocking gaps and `MATCH_VERSION` (3) are unchanged; the 40 acceptance scenarios are preserved.
- Extracted client ranking into `apps/web/src/search.ts`:
  - `feedbackAdjustment()` clamps to ±10 using `round(score / 10)`;
  - `rankOpportunity()` uses strict status tiers so feedback only breaks ties within a tier; `excluded` remains -100 and `not_recommended` stays fixed.
- Dashboard (`App.tsx`/`styles.css`): card positive/negative feedback note, sidebar notice and report summary explaining feedback only adjusts ordering and never overrides exclusions, gaps or scores.
- Tests added:
  - `apps/server/src/modules/discovery/feedback.test.ts` (3 tests): inactive without decisions; positive/negative derivation, excluded/decided/closed/incomplete/neutral targets not annotated, no mutation; ties neutral, applied outweighs ignored;
  - `store.test.ts` (+1): saved/ignored state changes add signals without altering any match, blocked gaps, questions, exclusions or null scores;
  - `search.test.ts` (+1): bounded adjustment, strict tier ordering, excluded always lowest, `not_recommended` fixed, feedback ordering within a tier.
- Browser-validated with local Playwright + Chromium against temporary synthetic `DATA_DIR` (API 4310 + Vite 5173):
  - 375x812, 390x844, 768x1024, 1440x900;
  - document width matched viewport and no console or page errors;
  - positive/negative card notes shown, excluded card had no feedback and stayed "Incompatível", blocked card kept "Informação por confirmar" with its ordering note;
  - sidebar/report transparency text present and save-state interaction at 1440 updated feedback counts, removed the saved card's feedback note and kept the excluded card excluded.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-12), `DECISIONS.md` (ADR-017), `MASTER_PLAN.md`, `MATCHING.md` and `PRIVACY.md`.

### Verification

- Targeted tests: 5 files, 67 passed (feedback, store, web search, acceptance, review).
- `npm run build`: passed; 139 modules, JS 405.00 kB (122.02 kB gzip), CSS 7.49 kB (2.41 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- Full `npm test -- --reporter=dot`: passed on final clean run; 47 files, 1809 passed, 3 skipped (~37.4 s). Two intermediate parallel runs hit known transient KI-01 failures (`logging.test.ts` timeout and `processes.test.ts` `ECONNREFUSED`; once `itjobs/client.test.ts` spacing assertion at 98.1 ms); each affected file passed in isolation and the final full run passed.
- `git diff --check`: clean.

### Decisions

- Feedback signals are derived on every read, ordering/explanations only, with no migration or stored data (ADR-017).
- Hard-excluded items are never examples or annotated; feedback cannot change match status, score, coverage, exclusions or unknown facts; `MATCH_VERSION` stays 3.

### Open items

- M9-03 broader browser/E2E flows (manual details, application state, CV) still to automate.
- Optional milestones (M6-01 Telegram, M7-02 cover letter/checklist, M8-01 aggregate skill gaps) and Milestone 5 preference history remain not started.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics remain unverified until authorised deployment/migration.
- Local old `data/jobfinder.db` remains untouched/unmigrated.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 1, M4 and M5-01/M5-02 are complete; start with M9-03 broader local browser/E2E coverage or an optional next milestone. Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-22 - Session 6: M9-03 reproducible local browser E2E

### Starting point

- Continued on branch `main` from commit `a2677d9 feat: add editable availability date ranges`; preserved uncommitted M5-02 changes.
- Inspected built API static serving, manual details dialog/form labels, application state controls/tabs and CV panel endpoints/labels.
- No commit, push, merge, deployment, production access or migration was performed.

### Work completed

- Added `scripts/e2e-local.mjs` and the root `test:e2e` npm script (`npm run build && node scripts/e2e-local.mjs`).
  - Requires Node 24 and built artifacts, performs a loopback port preflight (default `127.0.0.1:4311`, override `E2E_PORT`), creates a temporary synthetic `DATA_DIR` with a synthetic profile v2 (fictional identity) and three synthetic Cloudflare opportunities, starts the local API serving the built web bundle (no Vite), drives headless Playwright Chromium (optional `CHROMIUM_PATH`), and stops the API/removes the temp directory afterwards.
  - No real candidate data, `data/`, external provider requests or Groq usage.
  - Manual details flow: completes an incomplete card through the dialog, checks "Alterações guardadas." notice, persisted details, `recommended` match status and reload persistence.
  - Application state flow: new -> saved -> applied -> ignored, checking sidebar counts, API state and reload persistence across tabs.
  - Local CV flow: deterministic local preview PDF iframe, per-vacancy summary edit, dirty/approval guard, preview update, approval download `CV-Cloudflare-202-v1.pdf`, archived metadata (`approved`, `local`, template 2), reload history and byte-identical saved-PDF re-download; asserts profile file bytes unchanged and the per-vacancy edit absent from API storage.
  - Viewport checks at 375x812, 390x844, 768x1024 and 1440x900: document width equals viewport, manual dialog inside viewport, archived CV download available, no console/page errors.
- Fixed script-only selector/timing issues during development; no product code or matching/privacy/access-control logic changed.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md` (M9-03 done), `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-01, KI-05), `DECISIONS.md` (ADR-018), `MASTER_PLAN.md`, `AGENTS.md` command table and `docs/architecture/OVERVIEW.md`.

### Verification

- `npm run build`: passed; 139 modules, JS 405.00 kB (122.02 kB gzip), CSS 7.49 kB (2.41 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed end-to-end, including CV PDF generation in local Chromium and all four viewports.
- Full `npm test -- --reporter=dot`: passed cleanly; 47 files, 1809 passed, 3 skipped, ~47.0 s.
- `git diff --check`: clean.

### Decisions

- Add a reproducible synthetic-data local browser E2E harness as ADR-018: build, serve the built web bundle from the local API, temporary synthetic `DATA_DIR`, Playwright/Chromium, unique synthetic login/origin, loopback port 4311 by default with `E2E_PORT` override, no network providers or Groq.

### Open items

- Optional milestones (M6-01 Telegram, M7-02 cover letter/checklist, M8-01 aggregate skill gaps) and Milestone 5 preference history remain not started.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics remain unverified until authorised deployment/migration.
- Local old `data/jobfinder.db` remains untouched/unmigrated.
- Browser E2E covers main flows only; extend it when UI flows change.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 1, M4, M5-01/M5-02 and M9-03 are complete; next choose an optional milestone (M6-01/M7-02/M8-01), Milestone 5 preference history, or the M2-01 provider audit if verified official sources are available. Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-23 - Session 7: M5-03 explicit preference history and restore

### Starting point

- Continued on branch `main` from commit `e332369 test: add reproducible local browser E2E validation` (which included M5-02 and M9-03); working tree was clean before M5-03 work.
- Read repository instructions, current state, tasks, architecture notes and recent tests, then selected the remaining Milestone 5 deliverable (preference history) with an explicit-save/restore design.
- No commit, push, merge, deployment, production access or migration of local `data/jobfinder.db` was performed.

### Work completed

- Added shared `preferenceHistoryEntrySchema` / `PreferenceHistoryEntry` in `packages/shared/src/discovery.ts` (strict id, savedAt, validated preferences).
- Added additive Drizzle schema `preference_history` and migration `0009_preference_history.sql` (+ snapshot/journal metadata): `id` autoincrement, integer `saved_at`, `preferences` JSON object with check constraint, `(saved_at, id)` index. Legacy `discovery_settings` columns are not altered.
- Updated `apps/server/src/modules/discovery/store.ts`:
  - `setPreferences(db, p, savedAt = Date.now())` records a snapshot only when validated serialized preferences change, in the same immediate transaction as the settings update, pruning to newest 50 entries; identical saves deduplicate.
  - `preferenceHistory(db, limit = PREFERENCE_HISTORY_LIMIT)` returns newest-first `PreferenceHistoryEntry[]`, defensively skips corrupt/unrecognized snapshots and handles limit <= 0.
  - `restorePreferences(db, id, savedAt)` rejects unknown/corrupt ids without writes and reuses normal `setPreferences`, so matching rules and exclusions remain authoritative.
- Added authenticated routes in `apps/server/src/http/discovery.route.ts`: `GET /api/v1/discovery/preferences/history` and `POST /api/v1/discovery/preferences/restore` with strict `{ id: positive int }`, fixed 400/404 messages with no input echo, existing host/origin/auth guards and response `{ ok: true, preferences }`.
- Updated Preferences UI in `apps/web/src/forms.tsx`, `App.tsx` and `styles.css`: dialog fetches history, shows Europe/Lisbon date, controlled summary, current-version marker and explicit "Restaurar esta versão" button; App shows "Preferências restauradas."; dialog scrolls and history list stays responsive.
- Extended `scripts/e2e-local.mjs`: saves commute 25 -> 35, verifies dedup/current marker, restores older 25 version, checks API state/history `[25, 35, 25]` and reload persistence, profile bytes unchanged, and Preferences dialog overflow at 375/390/768/1440 px.
- Added tests: `store.test.ts` (+2: explicit change/dedup/restore preserving `not_recommended`, exclusion and blocking gap, retention/corrupt snapshots), `discovery.test.ts` (+1: auth/origin/strict validation/no-secret-echo/404/persistence), updated `privacy.test.ts` table/column assertion.
- Updated docs: `CURRENT_STATE.md`, `TASKS.md` (M5-03 done, M9-01/M9-03), `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-01/KI-05/KI-12/KI-13), `DECISIONS.md` (ADR-019), `MASTER_PLAN.md`, `docs/architecture/MATCHING.md`, `PRIVACY.md`, `OVERVIEW.md`.

### Verification

- Targeted: store + HTTP discovery 30 passed; privacy tests 26 passed; feedback/review/acceptance subsets passed.
- `npm run build`: passed; 139 modules, JS 407.13 kB (122.56 kB gzip), CSS 7.98 kB (2.51 kB gzip), `postal-mime` 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed, including preference history save/dedup/restore/persistence and four-viewport dialog checks, manual/application/CV flows unchanged.
- Full `npm test -- --reporter=dot`: passed cleanly; 47 files, 1812 passed, 3 skipped, ~45.8 s. One intermediate full run hit the known `itjobs/client.test.ts` abort/request-count timing flake; isolated file passed 45 tests and full rerun clean.
- `git diff --check`: clean.

### Decisions

- ADR-019: explicit preference history snapshots with normal-rule restore. Additive migration 0009, controlled validated preference JSON only, newest 50, deduplicated changed saves, explicit authenticated restore creating a new snapshot, no automatic matching/ordering/feedback effect, `MATCH_VERSION` stays 3.

### Open items

- Milestone 1, M4, all Milestone 5 tasks (M5-01/M5-02/M5-03) and M9-03 are complete.
- Optional milestones (M6-01 Telegram, M7-02 cover letter/checklist, M8-01 aggregate skill gaps) remain not started.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics/migration (including additive 0009) remain unverified until authorised deployment; local old `data/jobfinder.db` remains untouched/unmigrated.
- Browser E2E covers main flows; extend it when UI flows change.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 5 is complete; choose the next highest-priority unblocked task (optional M6-01/M7-02/M8-01 or M2-01 provider audit with verified sources). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-23 - Session 8: M6-01 optional Telegram notifications

### Starting point

- Continued on branch `main` from commit `e332369 test: add reproducible local browser E2E validation`; preserved uncommitted M5-03 preference history changes.
- Read repository instructions, config/startup/worker patterns, discovery review summary, schema/migrations, privacy docs and test conventions.
- No commit, push, merge, deployment, production access, live Telegram request or migration of local `data/jobfinder.db` was performed.

### Work completed

- Added optional Telegram notification module `apps/server/src/modules/notifications/telegram.ts`:
  - Disabled by default. Configuration comes from `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and optional `TELEGRAM_DAILY_TIME` (default `07:00`) in the worker/CLI process environment, or from private `DATA_DIR/cv/.env.telegram` when no Telegram environment variable is set. Any Telegram environment variable takes precedence.
  - Strict validation of the enabled flag, numeric bot token, numeric chat id and `HH:MM` time; invalid states return only fixed reason labels and never echo tokens/chat ids.
  - Daily message is built only from aggregate `ReviewSummary` counts and fixed labels (no titles, descriptions, contacts, profile fields or provider data).
  - Sends one plain-text POST to the fixed Telegram `sendMessage` endpoint with an 8-second timeout, no redirects, strict `{ ok: true }` response validation and all errors contained as `false`; credentials are never stored in SQLite or logged.
  - Added singleton `telegram_state` table (additive migration `0010_telegram_state.sql` + Drizzle snapshot/journal): only `id`, `last_sent_at`, `last_attempt_at` and `attempts`, with singleton and non-negative checks. No secret or candidate column.
  - At most one daily summary per Europe/Lisbon day after the scheduled time; atomic immediate-transaction claim prevents concurrent duplicate sends; failures retry at most three times per day, at least 15 minutes apart, then stop until the next Lisbon day. Successful delivery resets attempts.
- Added `npm run telegram:check` (`apps/server/src/telegram-check.main.ts`): validates private configuration and sends one fixed test message; reports disabled/invalid/sent/failed with fixed messages and never prints credentials. No `.env` file is loaded for Telegram.
- Worker integration: `worker.main.ts` passes `config.dataDir`; `runWorker` loads Telegram config once at startup (disabled when no `dataDir`), reports invalid configuration with a fixed warning reason and continues, and sends notifications after discovery/analysis work with failure isolation and fixed log labels only.
- Updated `.env.example` with reference Telegram variables and explicit no-secrets/private-file guidance.
- Added tests:
  - `telegram.test.ts` (11 tests): disabled by default and explicit validation/precedence; invalid enabled/token/chat/time values rejected without echo; fixed aggregate message; fixed endpoint/timeout/redirect/validation and contained failures; once-per-day sending, timestamps-only row, fixed payload without vacancy/source data and daily-time-change guard; bounded retries and next-day reset; concurrent send claims only once; CLI check disabled/invalid/sent/failed without secrets.
  - `worker.test.ts` (+3 tests): disabled default makes no network call; enabled mocked fetch sends the daily aggregate summary and worker keeps running without token/chat in logs; invalid config warns and never calls network.
  - `privacy.test.ts`: migrated table list includes `telegram_state` and asserts its columns are exactly `id`, `last_sent_at`, `last_attempt_at`, `attempts`.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md` (M6-01 done, M9-01 counts), `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-09 updated, KI-14 added), `DECISIONS.md` (ADR-020), `MASTER_PLAN.md`, `AGENTS.md`, `README.md`, `.env.example`, `docs/development/DEPLOYMENT.md`, `docs/architecture/OVERVIEW.md` and `docs/architecture/PRIVACY.md`.

### Verification

- Targeted: `telegram.test.ts`, `worker.test.ts`, `privacy.test.ts` passed (3 files, 45 tests).
- Full `npm test -- --reporter=dot`: passed cleanly on two runs; 48 files, 1826 passed, 3 skipped, ~43.5 s then ~27.4 s.
- `npm run build`: passed; 139 modules, JS 407.13 kB (122.56 kB gzip), CSS 7.98 kB (2.51 kB gzip), `postal-mime` 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed unchanged synthetic browser flows (manual details, application state, preference history/restore, CV preview/approve/download, four viewports, no console/page errors).
- `git diff --check`: clean.

### Decisions

- ADR-020: optional Telegram daily aggregate notifications with private configuration. Disabled unless explicitly enabled; private env/file config precedence; fixed aggregate-only payload; fixed endpoint/timeout/validation; additive `telegram_state` migration 0010 storing only timestamps/attempt counters; atomic daily claim; max three retries per day 15 minutes apart; worker failure isolation; no browser/API exposure or credential logging; tests mock `fetch`.

### Open items

- Milestone 1, M4, all Milestone 5 tasks (M5-01/M5-02/M5-03), M6-01 and M9-03 are complete.
- Optional milestones M7-02 truthful cover-letter/application checklist and M8-01 aggregate learnable skill gaps remain not started.
- M2 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics/migration (including additive 0009 and 0010) remain unverified until authorised deployment; local old `data/jobfinder.db` remains untouched/unmigrated.
- Telegram notifications are aggregate daily summaries only, read configuration at worker startup and have no browser UI or real-time/per-vacancy alerts (KI-14).
- Browser E2E covers main flows; extend it when UI flows change.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 5 and M6-01 are complete; choose the next highest-priority unblocked task (optional M7-02/M8-01 or M2-01 provider audit with verified official sources). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-23 - Session 9: M7-02 truthful application checklist, status history and cover-letter drafts

### Starting point

- Continued on branch `main` from commit `e332369 test: add reproducible local browser E2E validation`; preserved uncommitted M5-03 preference history and M6-01 Telegram changes.
- Read repository instructions, current docs, shared discovery/candidate contracts, schema/migrations, discovery store/routes, CV content patterns, web card patterns and E2E harness.
- No commit, push, merge, deployment, production access, live provider/Telegram/Groq call or migration of local `data/jobfinder.db` was performed.

### Work completed

- Extended `packages/shared/src/discovery.ts` with strict application contracts: `APPLICATION_MANUAL_CHECKS`, `APPLICATION_CHECKLIST_IDS`, `applicationChecklistEntrySchema`/`ApplicationChecklistEntry`, `applicationStateHistoryEntrySchema`/`ApplicationStateHistoryEntry`, `coverLetterDraftSchema`/`CoverLetterDraft`, and optional `Opportunity.checklist`/`stateHistory`. Final schema bounds were relaxed to 12000 chars/100 evidence/100 gaps for larger approved profiles (re-verified with build, targeted tests, full suite and E2E).
- Added additive Drizzle tables and migration `0011_application_tracking.sql` (+ snapshot/journal metadata):
  - `application_state_history`: `id`, `opportunity_key` (FK cascade), controlled `state`, `changed_at`, `(opportunity_key, changed_at, id)` index and state check.
  - `application_checklist`: composite key `(opportunity_key, item)`, controlled manual item check, `checked_at`, FK cascade.
  - Stores only keys, controlled codes and timestamps; no notes, profile fields or vacancy content.
- Added `apps/server/src/modules/discovery/application.ts` (`buildApplicationChecklist`): derives conditions (done only for confirmed compatible `recommended`/`good_match`; blocked for exclusions/closed), CV (approved archived version) and applied (`state === 'applied'`) plus explicit manual ticks. Does not affect matching.
- Updated `apps/server/src/modules/discovery/store.ts`: `inbox()` batch-loads manual ticks and state history newest-first and exposes derived checklist/history; added `setChecklistItem()` (immediate transaction, idempotent insert/delete, false for unknown vacancy) and `recordStateChange()`.
- Updated `apps/server/src/http/discovery.route.ts`:
  - `PATCH /api/v1/discovery/checklist` strict `{ ref, item, done }`, existing auth/host/origin guards, 400 fixed message, 404 unknown vacancy, `{ ok: true }`.
  - `PATCH /api/v1/discovery/item` appends state history only when state changes.
  - `POST /api/v1/discovery/cover-letter` strict `{ ref }`, 404 unknown vacancy, 422 fixed messages for missing/malformed profile or unknown role; reads private profile read-only and returns draft with `no-store`.
- Added `apps/server/src/modules/cv/cover-letter.ts`: deterministic Portuguese draft using only controlled vacancy facts and CV-visible approved profile entries (skills `includeInCv`, public projects/experience `includeInCv`); accurate category wording; cites only evidenced skills; lists gaps separately; omits contact details, private/non-CV entries and original descriptions; not persisted. Extracted `vacancyGapMessages()` in `content.ts` for CV gap reuse.
- Added web `apps/web/src/Application.tsx` and integrated it in card actions: collapsible manual application panel with checklist toggles, blocked warning, cover-letter generation/edit/copy/download `.txt`, evidenced skills/gaps and manual-review/no-submission wording, and state history; responsive styles in `styles.css`.
- Added/updated tests:
  - `cover-letter.test.ts` (4 tests) and `application.test.ts` (2 tests).
  - `store.test.ts` (+2 tests): checklist derivation/persistence/clear/unknown and newest-first state history without matching changes.
  - `discovery.test.ts` (+2 tests): checklist/state history auth/strict validation/no secret echo/persistence/matching unchanged; cover-letter auth/strict validation/missing & malformed profile/unknown role/gaps/no contact details/profile unchanged/no storage.
  - `privacy.test.ts`: exact table/column assertions for the two new tables.
  - `scripts/e2e-local.mjs`: checklist tick persistence, cover-letter generation/edit/download and profile immutability, state history transitions, four-viewport checklist metrics.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-01/KI-05 updates, KI-15), `DECISIONS.md` (ADR-021), `MASTER_PLAN.md`, `README.md`, `docs/development/DEPLOYMENT.md`, `docs/architecture/OVERVIEW.md`, `DISCOVERY.md`, `MATCHING.md`, `PRIVACY.md`, and this session log.

### Verification

- Targeted: `application.test.ts`, `cover-letter.test.ts`, `discovery.test.ts`, `store.test.ts`, `privacy.test.ts` passed (5 files, 66 tests).
- `npm run build`: passed; 140 modules, JS 412.94 kB (123.97 kB gzip), CSS 8.63 kB (2.61 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed with new application checklist/cover-letter/state history flows and four viewports; profile bytes unchanged, no console/page errors.
- Full `npm test -- --reporter=dot`: passed cleanly twice; 50 files, 1836 passed, 3 skipped (~43.1 s, then ~45.4 s on the final rerun after the cover-letter schema-bound adjustment). One intermediate full run hit known KI-01 flakes (`processes.test.ts` ECONNREFUSED and `render.test.ts` 90 s timeout under parallel load); affected files passed in isolation and the full reruns passed cleanly.
- `git diff --check`: clean.

### Decisions

- ADR-021: truthful local application preparation without automatic submission. Additive migration 0011 stores only controlled checklist ticks/state history; checklist conditions derive from confirmed compatible evaluation; cover-letter drafts are deterministic, CV-visible-profile/controlled-vacancy grounded, omit contact details and unevidenced claims, list gaps separately, are not persisted and never auto-submit; manual-only UI with explicit wording.

### Open items

- Milestone 1, M4, all Milestone 5 tasks (M5-01/M5-02/M5-03), M6-01, M7-02 and M9-03 are complete.
- Optional M8-01 aggregate learnable skill gaps remains not started; M2-01 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics/migration (including additive 0009, 0010 and 0011) remain unverified until authorised deployment; local old `data/jobfinder.db` remains untouched/unmigrated.
- Cover-letter drafts are deterministic template text without AI variants or automatic contact insertion; only two checklist items are manually tickable; state history records explicit PATCH transitions (KI-15).
- Browser E2E covers main flows including application preparation; extend it when UI flows change.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 5, M6-01 and M7-02 are complete; choose the next highest-priority unblocked task (M8-01 aggregate learnable skill gaps or M2-01 provider audit with verified official sources). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-23 - Session 10: M8-01 aggregate learnable skill gaps

### Starting point

- Continued on branch `main` from commit `e332369 test: add reproducible local browser E2E validation`; preserved uncommitted M5-03 preference history, M6-01 optional Telegram and M7-02 application preparation changes.
- Read repository instructions, current state, tasks, shared discovery/taxonomy/candidate contracts, discovery store/routes/review/feedback/match, CV content helpers, web dashboard/sidebar and the synthetic E2E harness.
- No commit, push, merge, deployment, production access, live provider/Telegram/Groq call or migration of local `data/jobfinder.db` was performed.

### Work completed

- Extended `packages/shared/src/discovery.ts` with strict aggregate learning-plan contracts: `HARD_EXCLUSION_CATEGORIES`, `HardExclusionCategory`, `learnableSkillGapSchema`/`LearnableSkillGap`, `hardExclusionCountSchema`/`HardExclusionCount`, `skillGapsSummarySchema`/`SkillGapsSummary` and `Inbox.skillGaps`.
- Added `apps/server/src/modules/discovery/gaps.ts`:
  - `summarizeSkillGaps(items, preferences, evidence)` derives gaps on every read; no table, migration or stored state.
  - Relevant opportunities are open (`!closedAt`), not ignored, not excluded and without `match.exclusions`, with a known role in `preferences.roles`.
  - Confirmed hard exclusions (stored items with excluded status or exclusions) are reported separately by fixed category (deduplicated per opportunity; unknown reasons map to `OTHER`) and never contribute learnable gaps.
  - With approved profile evidence, evidenced skills are matching profile skills (`evidence.skills`) plus public CV-visible project/experience tags (`evidence.projectSkills`); missing controlled `details.skills` are aggregated across relevant opportunities, sorted by count descending then skill code, capped at 20, with `techLabel()` labels, fixed `Estudar e praticar <label>` topics and integer share percentages. Without evidence, `profileAvailable` is false and `learnable` is empty.
  - Strict schema parse; output contains only controlled codes/labels/topics, bounded counts and shares.
- Wired `inbox()` in `apps/server/src/modules/discovery/store.ts` to return `skillGaps: summarizeSkillGaps(items, p, evidence)` after feedback. `evaluate()`, match objects, ranking, feedback, application data and `MATCH_VERSION` (stays 3) are unchanged; the 40 acceptance scenarios are untouched.
- Added dashboard sidebar panel in `apps/web/src/App.tsx` and styles in `styles.css`: collapsible "PLANO DE APRENDIZAGEM" showing aggregate relevant count, learnable themes/counts/percentages, separate confirmed-exclusion counts by category, profile-unavailable and no-gap messages, plus explicit wording that it only suggests study topics, is not an employment guarantee and does not change scores or exclusions.
- Added/updated tests:
  - `gaps.test.ts` (3 tests): relevant/hard-exclusion separation, profile/project evidence and no-profile behavior, bounded deterministic ordering.
  - `store.test.ts` (+1 test, now 13): on-read aggregation, ignore/state change without altering matches or storing profile data, unpaid hard exclusion separation.
  - `discovery.test.ts` (+1 test): aggregate-only schema, `no-store`, profile grounding, no personal fields in response/logs/database.
  - `scripts/e2e-local.mjs`: added synthetic unpaid excluded vacancy and controlled skills, learning-plan assertions before and after ignoring a vacancy, and one-gap/one-exclusion layout checks at 375/390/768/1440 px without console/page errors.
- Updated persistent docs: `CURRENT_STATE.md`, `TASKS.md` (M8-01 done, M9-01/M9-03), `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-01/KI-05 updates, KI-16), `DECISIONS.md` (ADR-022), `MASTER_PLAN.md`, `README.md`, `docs/architecture/OVERVIEW.md`, `DISCOVERY.md`, `MATCHING.md`, `PRIVACY.md` and this session log.

### Verification

- Targeted: `gaps.test.ts`, `store.test.ts`, `discovery.test.ts`, `acceptance.test.ts` passed (4 files, 79 tests).
- `npm run build`: passed; 140 modules, JS 415.70 kB (124.81 kB gzip), CSS 8.98 kB (2.68 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed with new learning-plan assertions and four-viewport layout checks; no console/page errors and profile bytes unchanged.
- Full `npm test -- --reporter=dot`: passed cleanly twice; 51 files, 1841 passed, 3 skipped (~42.5 s and ~47.7 s). Two intermediate full runs hit known KI-01 flakes: `sources/itjobs/client.test.ts` timing (isolated 45 passed), then after the final UI wording clarification `logging.test.ts` timeout plus `processes.test.ts` `ECONNREFUSED` (isolated 51 passed, 3 skipped); affected-file checks and full reruns passed cleanly.
- `git diff --check`: clean.

### Decisions

- ADR-022: aggregate learnable skill gaps derived on read without automatic matching effect. Strict shared contracts, read-derived `summarizeSkillGaps()` from controlled codes and approved matching/project evidence, separate hard-exclusion counts by category, bounded deterministic labels/topics/counts/share, no migration/storage, no matching/ranking/feedback/application effect, truthful manual-only UI wording.

### Open items

- Milestone 1, M4, all Milestone 5 tasks (M5-01/M5-02/M5-03), M6-01, M7-02, M8-01 and M9-03 are complete.
- M2-01 provider audit remains blocked on verified official documentation/permission.
- Production diagnostics/migration (including additive 0009, 0010 and 0011) remain unverified until authorised deployment; local old `data/jobfinder.db` remains untouched/unmigrated. M8-01 adds no migration.
- Learning plan is aggregate deterministic guidance without personalised sequencing, course links or progress tracking (KI-16).
- Browser E2E covers main flows including the learning-plan panel; extend it when UI flows change.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Milestone 5, M6-01, M7-02, M8-01 and M9-03 are complete; choose the next highest-priority unblocked task (M2-01 provider audit with verified official sources). Do not touch production, commit, push or deploy without explicit authorisation.

## 2026-12-26 - Session 11: M2-01 provider permission and official documentation audit

### Starting point

- Continued on branch `main` from commit `e332369 test: add reproducible local browser E2E validation`; preserved uncommitted M5-03 preference history, M6-01 optional Telegram, M7-02 application preparation and M8-01 aggregate learnable skill-gap changes.
- Read repository instructions, current state, tasks, provider docs, architecture notes and recent session history.
- No commit, push, merge, deployment, production access, live provider credentials/quota, job import or migration of local `data/jobfinder.db` was performed.

### Work completed

- Completed M2-01 using official provider documentation and terms only (no third-party summaries or unofficial APIs as authority).
- Reviewed and recorded current official findings for:
  - Himalayas: public JSON API with `/jobs/api` browse, `/jobs/api/search` filters and single-job status lookup; no key required/optional free key; terms clauses 113 and 30A permit personal and commercial integrations with conditions (API `applicationLink`, visible source credit/link, own app only/no third-party passing, cache/remove expired, private server-side keys); keyed rate limits 60/min + 10,000/UTC day; unkeyed shared public allowance. Audit passed for a future adapter under conditions.
  - Adzuna: official `/v1/api/jobs/{country}/search/{page}` with `app_id`/`app_key`; personal job search permitted, but commercial licence needed for behind-login/paywall listings, full descriptions, published derived figures, commercial analysis and other uses; live refresh/closed-job removal and attribution required; plan limits in account. Conditional, not approved.
  - Remote OK: public JSON endpoint and embedded API terms require follow link back/source mention and no logo without permission; official sources reviewed did not state rate limits, storage/expiry rules or formal schema. Not fully verified.
  - We Work Remotely: official API terms prohibit competing job-search/board use, require Apply routing through weworkremotely.com and explicitly prohibit scraping/copying/saving/storing data. Rejected for persistent local storage.
  - EURES: legal notice permits re-use with ELA source acknowledgment and prohibits logo use; no official public API/feed docs or automated permission verified. Not ready.
  - Lever: public published-postings GET docs (modes json/iframe/html, employer-specific site slug, no GET key, published jobs may be scraped by third parties); POST applications keyed/rate-limited; GET rate limits, attribution/storage/expiry and customer TOS third-party restrictions unresolved. Not approved.
  - Recruitee: Careers Site API requires per-company user-scoped `X-Careers-Sites-Token` (deadline 2027-02-10) for `/offers` endpoints; XML feed is job-board partner scoped and not covered by token. Not ready.
  - The Muse: old API docs URL no longer serves current API docs; no current official public API docs verified. Not ready.
  - Landing.Jobs: terms prohibit copying/storing/scraping/republishing platform material except browser cache; no official public API verified. Rejected.
  - Workable, Teamtailor, Personio, SAP SuccessFactors, BambooHR, Workday: official materials describe customer/employer ATS or own-site XML feeds, not a general public candidate feed with permission; not ready.
  - IEFP, Expresso Emprego, Sapo Emprego, Empregos Online and university portals: no official public API/feed/automated permission verified; keep manual links/search shortcuts.
- Updated `docs/development/PROVIDERS.md` and `docs/discovery-providers.md` with the audit matrix, per-provider findings, decisions and official source links.
- Recorded ADR-023 (M2-01 audit and Himalayas-only M2-03 scope).
- Updated `docs/development/TASKS.md` (M2-01 done; M2-03 next, scoped to Himalayas under ADR-023), `CURRENT_STATE.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-04), `MASTER_PLAN.md` and `docs/architecture/DISCOVERY.md`. No source code or tests changed; no provider adapter was implemented; ITJobs remains paused.

### Verification

- Documentation-only increment: official provider docs/terms fetched read-only on 2026-12-26; no live provider API calls with credentials, no job imports, no Groq/Telegram quota and no production access.
- No source or test files changed, so build, Vitest and browser E2E were not rerun; latest code results remain session 10 (51 files, 1841 passed, 3 skipped; build and E2E passed).
- `git diff --check`: clean after the documentation patch.

### Decisions

- ADR-023: M2-01 official-source audit completed; Himalayas is the only provider approved for a future M2-03 adapter under strict official conditions (API `applicationLink`, visible source credit/link, expiry/removal, private optional key, rate limits, controlled-facts-only storage, offline synthetic tests). Adzuna conditional; We Work Remotely and Landing.Jobs rejected for persistent local storage; other candidates unverified/not ready. No provider implemented; ITJobs remains paused.

### Open items

- M2-03 is next and scoped to the Himalayas adapter only under ADR-023 conditions; all other new providers require a new official audit/ADR.
- M3-02 mailbox/alert automation remains blocked pending a legitimate authorised mechanism and private user configuration.
- M9-04 authorised deployment remains blocked pending explicit user authorisation; production diagnostics and additive migrations 0009, 0010 and 0011 remain pending an authorised deployment. Local old `data/jobfinder.db` remains untouched/unmigrated.
- Uncommitted M5-03, M6-01, M7-02, M8-01 and documentation changes remain in the working tree; no commit was made.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. Implement M2-03 for Himalayas only under ADR-023 conditions with offline deterministic tests and privacy checks, or choose the next highest-priority unblocked task. Do not add other providers without a new official audit; keep ITJobs paused. Do not commit, push, deploy or migrate without explicit authorisation.

## 2026-12-26 — Session 12: M2-03 Himalayas provider adapter

### Starting point

- Continued on branch `main` from `e332369 test: add reproducible local browser E2E validation`; preserved the extensive pre-existing uncommitted M5-03, M6-01, M7-02, M8-01 and provider-audit changes.
- The task register still marked M2-03 as `next`, while the worktree already contained the Himalayas adapter, migration 0012, integration tests and visible source attribution. Reviewed these changes against ADR-023 before updating task status.
- No production server, live provider credentials/quota, old local database, merge or deployment was accessed/used during implementation; the completed implementation and earlier pending milestones were later committed and pushed as `894e2fe` (see release checkpoint below).

### Work completed

- Verified the official public Himalayas search, browse and per-job status adapter, optional server-side key, bounded retry/backoff, 24-hour successful-poll spacing, four search-page/two browse-page/eight status-check budget, and provider failure isolation.
- Verified extraction only keeps controlled vacancy facts, dates and validated official API `applicationLink`; descriptions, company marketing content and raw responses are discarded. Expired feed items are excluded; missing tracked listings receive bounded status checks; confirmed closed/not-found records preserve manual details, state and application tracking.
- Verified visible Himalayas source attribution and the validated API application link are used in the dashboard; no listings are passed to third parties.
- Verified additive migration 0012 and mocked/synthetic privacy, rate-limit, expiry and preservation tests. Updated M2-03/M9 status, ADR-024, provider/architecture/deployment docs, README, test report, current state and next-session guidance. No queue architecture was rewritten.

### Verification

- Focused: 9 files, 136 passed (`himalayas`, boards/feeds, discovery store/routes, worker, ingestion privacy, links and database/migrations).
- `npm run build`: passed; TypeScript build plus production Vite bundle (140 modules).
- `npm test -- --reporter=dot --maxWorkers=2`: passed; 52 files, 1862 passed, 3 skipped.
- `npm run test:e2e`: passed using temporary synthetic data, including application tracking and 375/390/768/1440 px layouts with no browser console/page errors.
- No live Himalayas calls, production access, database migration, merge or deployment. Implementation and verification were committed and pushed to `origin/main` as `894e2fe`; the final docs-only checkpoint commit follows it.

### Decisions

- ADR-024 records the implementation boundary and bounded refresh policy. M2-03 is complete; no additional provider is approved. ITJobs remains paused.

### Open items

- M3-02 mailbox/alert automation is blocked pending a legitimate authorised mechanism and private configuration.
- M9-04 deployment remains blocked pending explicit authorisation; migrations 0009-0012 and production diagnostics await an authorised, backed-up deployment. The old local `data/jobfinder.db` remains untouched.
- Worktree changes from earlier milestones and M2-03 were committed and pushed to `origin/main` as `894e2fe`; the final verification/checkpoint on 2026-12-27 is recorded below.

### Release checkpoint (2026-12-27)

- Committed and pushed all pending M5-03, M6-01, M7-02, M8-01, M2-01 and M2-03 changes to `origin/main` as `894e2fe feat: Provider permission and official documentation audit`; working tree was clean and the branch synced before this docs-only checkpoint commit.
- Re-verified on Node.js 24.24.0: focused provider/integration/database suite 9 files, 136 passed; `npm run build` passed; `npm test -- --reporter=dot` passed with 52 files, 1862 passed, 3 skipped; `npm run test:e2e` passed with temporary synthetic data at 375/390/768/1440 px and no console/page errors; `git diff --check` clean.
- This docs-only checkpoint corrects stale uncommitted notes, adds Himalayas privacy/storage details, lists Himalayas in the integrated provider tables and is committed/pushed to `origin/main`. No production access, live provider credentials/quota, database migration or deployment occurred.

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. No implementation task is currently unblocked. Do not access production or migrate/deploy without explicit authorisation and a verified backup; keep ITJobs paused and do not add another provider without a new official audit.

## 2026-12-27 - Session 13: Extended local browser E2E coverage

### Starting point

- Continued on branch `main` from clean, synced commit `5eeaac5 docs: finalize M2-03 verification checkpoint` after explicit user request to continue.
- Read repository instructions, current state, tasks, next-session notes, known issues and architecture notes. No formal implementation task is unblocked (M3-02 and M9-04 are blocked), so took the documented KI-05/KI-09 next step: extend offline reproducible browser E2E coverage of remaining UI flows without touching application behavior or privacy boundaries.
- No production server, live provider credentials/quota, old local database, merge or deployment was accessed/used.

### Work completed

- Extended `scripts/e2e-local.mjs` (synthetic temporary `DATA_DIR` only, no external providers/Groq) with a fresh authenticated browser context:
  - Evaluation filter (`excluded`, `all`), preferred/unknown role filter, multi-word text filter (`docker remoto`) and experience filter (`above`) with expected cards, counts, status tags and empty-state text.
  - “O meu CV” profile editor availability date range: add range, save, verify `profile.json` retains existing identity/skills/projects plus the new range, verify reload persistence and verify match statuses/scores and preferences are unchanged (availability never affects matching).
  - “+ Adicionar” manual import: unsupported link warning/disabled button, Himalayas link with `utm_source=api` normalized to the canonical Himalayas link preserved as `applicationUrl`/Apply `href`, synthetic `.eml` alert extraction for a LinkedIn link, import notice/counts, API state and duplicate import ignored.
- Updated persistent docs for the session 13 verification and remaining E2E gaps: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md` (KI-05), `MASTER_PLAN.md` and this log. No application source, schema, migration, matching or privacy code changed.

### Verification

- `npm run test:e2e` (runs `npm run build`): passed; 140 modules built and all original plus new browser flows and 375/390/768/1440 px checks completed with no console/page errors.
- `npm test -- --reporter=dot`: passed; 52 files, 1862 passed, 3 skipped (~52.0 s).
- `git diff --check`: clean.
- No live provider calls, production access, database migration, merge or deployment.

### Decisions

- Test-only increment under KI-05/M9-03: no ADR required; coverage uses synthetic data and asserts existing invariants (availability informational only, canonical Himalayas link, duplicate-import behavior, privacy boundaries unchanged).

### Open items

- M3-02 mailbox/alert automation remains blocked pending a legitimate authorised mechanism and private user configuration.
- M9-04 deployment remains blocked pending explicit authorisation; migrations 0009-0012 and production diagnostics await an authorised, backed-up deployment. Old local `data/jobfinder.db` remains untouched.
- Browser E2E now also covers filters, profile availability editor and manual/`.eml` import; remaining gaps are full profile/settings fields beyond availability, optional Groq modes and live provider search flows (KI-05).

### Next session

Read `CURRENT_STATE.md`, `TASKS.md` and `NEXT_SESSION.md`. No implementation task is currently unblocked. Do not access production or migrate/deploy without explicit authorisation and a verified backup; keep ITJobs paused and do not add another provider without a new official audit.


## 2026-12-27 - Session 14: Authorised local database backup, migration and diagnostics

### Starting point

- Continued on branch `main` from clean, synced commit `8954609 docs: record session 13 E2E coverage checkpoint`.
- User explicitly authorised backing up, migrating and diagnosing the local `data/jobfinder.db` (M9-04 local).

### Work completed

- Verified no JobFinder API/worker processes were running.
- Observed `npm run db:backup` refuses pre-migration databases via `assertSchemaCurrent`, so created a verified pre-migration SQLite online backup under `data/backups/` (`journal_mode = delete`, `integrity_check = ok`, `foreign_key_check` empty).
- Ran `npm run db:migrate` to bring `data/jobfinder.db` up to date (including additive migrations 0009-0012).
- Ran `npm run db:backup` post-migration to verify the current-schema backup snapshot.
- Ran read-only `npm run jobs:diagnose` (`MATCH_VERSION` 3, 401 opportunities, 0 analysis failures).
- Updated `CURRENT_STATE.md`, `KNOWN_ISSUES.md` (KI-02 resolved locally), `TEST_REPORT.md`, `NEXT_SESSION.md` and this log. No source code, remote production server, commit or push was touched.

### Verification

- `npm run db:migrate`: exited 0 (`Database is up to date.`).
- `npm run db:backup`: exited 0 (verified post-migration snapshot under `data/backups/`).
- `npm run jobs:diagnose`: exited 0 (read-only; `MATCH_VERSION` 3, 401 opportunities, 0 analysis failures).

### Open items

- M3-02 mailbox/alert automation remains blocked pending a legitimate authorised mechanism and private user configuration.
- Remote/production M9-04 deployment remains blocked pending explicit production authorisation.

### M3-02 continuation (same session)

- Shared `references()` moved to `packages/shared/src/links.ts` and re-exported by `apps/web/src/links.ts` to eliminate duplication.
- Added `apps/server/src/modules/discovery/alerts.ts` (`processAlertFolder`), integrated into `apps/server/src/worker/worker.ts` inside an isolated `try/catch`.
- Worker scans `DATA_DIR/alerts/` (non-recursive, regular `.eml` files only, max 2 MB, max 20/tick), extracts supported canonical references, inserts controlled facts via `insert()`, and immediately deletes processed/oversized/invalid `.eml` files without logging filenames, subjects, senders or bodies.
- Added `alerts.test.ts` and worker integration test in `worker.test.ts`; updated `TASKS.md` (M3-02 `done`), `CURRENT_STATE.md`, `KNOWN_ISSUES.md` (KI-09), `MASTER_PLAN.md`, `NEXT_SESSION.md`, `TEST_REPORT.md` and `docs/architecture/{DISCOVERY,PRIVACY}.md`.
- Verified: targeted 3 files (`18 passed`), `npm run build` (`141` modules), `npm test -- --reporter=dot` (`53` files, `1866 passed`, `3 skipped`, `64.99 s`), `npm run test:e2e` (4 viewports, passed).
- Mitigated KI-01 parallel contention (`vitest.config.ts` `maxWorkers: 4`, `sources/itjobs/client.test.ts` `intervalMs: 200` keeping `> 100` assertion); full `npm test -- --reporter=dot` passed in `39.17 s` (`53` files, `1866` passed, `3` skipped).
- Extended `scripts/e2e-local.mjs` (`KI-05`) to verify personal profile field (`displayName`) persistence in `profile.json` and across reload; `npm run test:e2e` passed (`38 s`, 4 viewports, no console/page errors).
- Authorised production deployment (`M9-04`, `KI-03`) completed on 2026-12-27: verified pre- and post-migration SQLite backups, private CV copy, `git pull --ff-only`, `npm ci`, `npm run build` (`141` modules), `npm run db:migrate`, `jobfinder-api.service` and `jobfinder-worker.service` running on Node 24.24.0, and `npm run jobs:diagnose` verified (`MATCH_VERSION` 3, 414 opportunities: 279 analysed, 134 partial, 1 failed).
