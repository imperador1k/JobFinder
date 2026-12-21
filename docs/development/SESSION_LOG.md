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
