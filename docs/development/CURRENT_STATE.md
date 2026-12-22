# Current state

Last verified: 2026-12-22 (session 6). This is the concise snapshot; detailed history is in `SESSION_LOG.md`, decisions in `DECISIONS.md`, and backlog in `TASKS.md`.

## Repository and environment

- Branch: `main`.
- Latest commit: `a2677d9 feat: add editable availability date ranges`.
- Working tree contains uncommitted M5-02 (feedback ordering signals) and M9-03 (reproducible local browser E2E) changes; check `git status` before continuing.
- Node.js 24.24.0 is required (`engines: >=24 <25`).
- Current Windows runtime path: `C:\Users\User\AppData\Local\JobFinder\node-v24.24.0-win-x64\node.exe`.
- System Node on this workstation is v26 and incompatible with the repository engine.
- Stack: TypeScript 7.0.2, Fastify 5, React, Vite 8.4.2, SQLite/better-sqlite3, Drizzle, Zod, Pino, Vitest 5.1.2, Playwright/Chromium, optional Groq.
- Local `data/jobfinder.db` exists but predates current migrations. It was not migrated or modified.
- Production was not accessed in this session.

## Product baseline

- Discovery providers: SmartRecruiters (BoschGroup, Devoteam, NatixisInPortugal, AlterSolutions, Devexperts, Eurofins), Greenhouse (Cloudflare, Feedzai, Datadog, PagerDuty, Talkdesk), public Ashby boards (EverAI, Zego, Ashby), Jobicy and Remotive.
- Manual ingress: direct listing links and local `.eml` alert link extraction in the browser; original email stays local and is discarded after review.
- Description analysis: persistent queue in the worker for SmartRecruiters, Greenhouse, public Ashby and Jobicy; only controlled codes and bounded numbers are stored.
- Candidate profile: structured profile v2 at `data/cv/profile.json` is the source of truth; legacy migration is supported without inventing facts. Optional structured availability date ranges are edited in "O meu CV" and persisted additively in the same JSON file.
- CV workflow: offline Chromium PDF rendering, deterministic local selection, optional Groq selection/assisted writing, archived CV versions with status.
- Local browser E2E: `npm run test:e2e` builds the apps, seeds a temporary synthetic SQLite database and profile v2, serves the built web bundle from the local API, exercises manual details, application state and CV flows in Chromium, and checks 375/390/768/1440 px; no real data, external providers or Groq.
- Dashboard: "Para mim" combines confirmed best matches and promising review-needed roles; filters, manual condition editing, CV history and application state are present. The hero, sidebar and report panel show an aggregate daily review summary and stale-analysis visibility. Cards and the sidebar/report show feedback ordering notes derived from the candidate's own decisions, only adjusting order.
- Optional integrations: Groq is explicit opt-in and budgeted; Telegram is not implemented and stays optional/disabled by default; ITJobs importer remains paused.
- Access: API binds only to `127.0.0.1`; requests require the allowed Tailscale login, permitted host, and origin validation for writes.
- Diagnostics: `npm run jobs:diagnose` is read-only, privacy-safe and supports `-- --json`.

## Repository map

- `apps/server`: Fastify API, worker, database schema/migrations, discovery adapters, fact extraction, matching, analysis queue, CV generation and diagnostics.
- `apps/web`: React/Vite dashboard, filters, profile editor, link/email import, CV history and application state.
- `packages/shared`: Zod schemas and domain contracts (profile v2, discovery details, preferences, match).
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

## Milestone 1 verification additions

- Stale-recommendation/profile-update tests through the `inbox` path: `apps/server/src/modules/discovery/store.test.ts` (preference changes recalculate without migration, profile evidence tiers change scores, manual state/details survive, old rows recalc to v3).
- Synthetically generated full-description fixtures: `apps/server/src/modules/discovery/synthetic-descriptions.test.ts` (Greenhouse/SmartRecruiters-shaped descriptions with mocked fetch, temporary SQLite, extraction + queue + matching, privacy checks, unknown remains unknown, preferred years stay preferred).
- Provider resilience tests in `store.test.ts`: one failing provider does not roll back successful sources, failed rate-limit timestamp is not advanced, retries succeed later; repeated imports deduplicate, preserve manual state/details, keep user-provided longer smart-recruiter links, reopen closed items, keep reposts (new IDs) separate.
- Dashboard explanation polish:
  - score line states it is not employment probability;
  - role-mismatch note explains high numeric score with `not_recommended`;
  - exclusions have a visible "Excluída:" label;
  - blocking gaps show a visible "Para confirmar:" summary;
  - details separate "Evidência e critérios avaliados" from "Lacunas que impedem confirmação" / "Pontos a confirmar";
  - `matchGuidance()` in `apps/web/src/search.ts` is unit-tested.
- Browser validation with local Playwright + Chromium against a temporary synthetic database (no production/local real data): 375, 390, 768 and 1440 px; page width matched viewport at every size, no console or page errors, all explanation elements present. Mobile navigation horizontal scroll is intentional.

## Milestone 4 verification additions

- `apps/server/src/modules/discovery/review.ts`: `isStaleAnalysis()` flags completed analyses (`analysed`, `partial`, `manual_review`) produced by an extractor older than `FACTS_VERSION`; `summarizeReview()` computes aggregate daily-review counts from inbox items and the analysis summary (active new, published/added today in Europe/Lisbon, confirmed split, promising, review_required, incomplete, stale analyses, queue totals and failed/unavailable/manual-review counts).
- `packages/shared/src/discovery.ts`: adds `ReviewSummary`, `Inbox.review` and per-item `analysis.stale`; `publishedToday()` and `isPromisingForMe()` live in shared and are re-exported from `apps/web/src/search.ts` so server and web use identical rules.
- `inbox()` in `store.ts` derives stale flags and the review summary on every read; no schema migration.
- Dashboard (`App.tsx`/`styles.css`): hero shows today's new, confirmed split, pending confirmation and promising counts plus stale/queue/failed flags; sidebar shows stale count/warning and the renamed reanalysis action; report panel adds a "Revisão diária" aggregate block; stale cards show a visible warning.
- `review.test.ts` (3 tests): aggregate counting and queue math, stale predicate by status and extractor version, and an `inbox()` privacy check confirming candidate secret markers never appear in the review summary.
- Privacy: review output contains only numeric aggregates and fixed labels; no titles, descriptions, contacts, profile fields or raw provider responses.
- Browser validation with local Playwright + Chromium against temporary synthetic `DATA_DIR`: 375/390/768/1440 px, 5 cards, document width matched viewport, no console/page errors, daily summary, stale warning, report counts and stale card warning present; mobile navigation horizontal scroll is intentional.

## Milestone 5 verification additions

- Profile v2 adds optional `personal.availabilityRanges` (`id`, inclusive `start`/`end` ISO dates, `kind` = `available|limited|unavailable`, optional short note; max 24). Shared `availabilityRangeSchema` validates real dates, `start <= end`, unique ids and non-overlapping ranges; existing profiles without the field parse unchanged. `availabilityForDate()` does inclusive lookup.
- `Resume.tsx` adds a "Disponibilidade por datas" editor with date inputs, state selector, optional note, removal, current Lisbon-day status and an explicit privacy/matching hint; `forms.tsx` points users to that section. `personal.availability` remains the short CV text; date ranges are private planning data and are not included in the CV.
- No SQLite schema migration is needed (profile is private JSON at `data/cv/profile.json`). `profile.test.ts` verifies an existing profile file reads unchanged and gains ranges on save without losing fields, rejects invalid/overlapping ranges and echoes no private notes.
- `store.test.ts` proves availability ranges do not change match results, scores, review summary or hard exclusions; `candidate.test.ts` verifies schema/helper behavior and matching-evidence invariance.
- Browser validation with local Playwright + Chromium against temporary synthetic `DATA_DIR`: 375/390/768/1440 px, no document overflow and dialog inside viewport, no console/page errors; availability section, privacy hint, today status and all fields present; overlap error shown, second range saved and persisted while `personal.availability` remained intact.
- M5-02 feedback signals: new `apps/server/src/modules/discovery/feedback.ts` derives signals on every read (no schema migration, no new stored data). Saved (weight 1) and applied (weight 2) are positive examples; ignored (weight 1) is negative; hard-excluded items are never examples and never annotated. Traits are controlled role/skills/model/district codes with ties neutral.
- Similarity score is clamped to -100..100 (role ±40, skills ±40 weighted by vacancy skill fraction, model ±10, district ±5) and surfaced only when |score| >= 15 with a fixed reason stating it only adjusts order. Feedback attaches only to undecided `new`, non-closed, non-excluded, non-incomplete items; `review_required` can show the note while keeping its status and questions.
- Shared types add `FeedbackSignal`, `FeedbackSummary`, optional `Opportunity.feedback` and `Inbox.feedback`; the summary carries only positive/negative counts and `active`. Match objects, scores, statuses, coverage, exclusions and unknown facts are unchanged; `MATCH_VERSION` stays 3.
- Web ranking moved into `apps/web/src/search.ts` as `rankOpportunity()` plus bounded `feedbackAdjustment()` (clamped ±10, `round(score / 10)`). Ranking uses strict status tiers so feedback only breaks ties inside a tier; `excluded` stays `-100` and `not_recommended` stays fixed.
- Dashboard shows a positive/negative feedback line on cards, a sidebar notice and a report summary explaining that feedback only adjusts the order of new vacancies and never changes exclusions, gaps or scores.
- Tests: `feedback.test.ts` (3 tests: inactive without decisions; positive/negative signals and excluded/decided/closed/incomplete targets not annotated; ties neutral, applied outweighs ignored, no mutation), `store.test.ts` (+1 test: saved/ignored decisions add signals without changing any match, blocked gaps stay blocking, exclusions stay excluded/null score), `search.test.ts` (+1 test: bounded adjustment, status tiers cannot be crossed, excluded always lowest, `not_recommended` fixed).
- Browser validation with local Playwright + Chromium against temporary synthetic `DATA_DIR`: 375/390/768/1440 px, document width matched viewport, no console/page errors; positive/negative card notes shown, blocked card kept its tag, excluded card had no feedback and stayed "Incompatível", sidebar/report transparency present; changing a synthetic card to saved updated counts and removed its feedback note while the excluded card remained excluded.

## Milestone 9 verification additions

- `scripts/e2e-local.mjs` / `npm run test:e2e`: reproducible local browser E2E using a temporary synthetic `DATA_DIR`, synthetic profile v2 and three synthetic Cloudflare opportunities, with the built web bundle served by the local API; no real data, `data/`, network providers or Groq. Loopback port 4311 (`E2E_PORT` override), port preflight, optional `CHROMIUM_PATH`, and server/temp cleanup.
- Covers manual conditions (incomplete -> recommended, persisted after reload), application state (new -> saved -> applied -> ignored with counts/persistence), and deterministic local CV flow (preview, per-vacancy edit, approval guard, update, approve/download `CV-Cloudflare-202-v1.pdf`, history re-download byte-identical, profile bytes unchanged and edit absent from API).
- Checks 375x812, 390x844, 768x1024 and 1440x900: document width matches viewport, manual dialog inside viewport, archived CV download present, no console/page errors.

## Verification in this session

- `npm run build`: passed; 139 modules, JS 405.00 kB (122.02 kB gzip), CSS 7.49 kB (2.41 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- `npm run test:e2e`: passed; manual details, application state and CV flows validated against temporary synthetic data, including 375/390/768/1440 px with no console/page errors, document width matching viewport and unchanged profile bytes.
- Full `npm test -- --reporter=dot`: passed cleanly; 47 files, 1809 passed, 3 skipped, duration ~47.0 s.
- `git diff --check`: clean.
- No commits, pushes, merges or deployments were performed.

## Known limitations and blocked work

- Full suite occasionally times out under parallel load in `logging.test.ts` and `processes.test.ts`; both pass in isolation (see `KNOWN_ISSUES.md` KI-01).
- Production metrics and production diagnosis remain unverified until an authorised deployment runs migrations and diagnostics with production `DATA_DIR`.
- New provider integrations are blocked pending verified official documentation, credentials and permission.
- Mailbox/alert automation is blocked pending a legitimate authorised mechanism and private user configuration.
- Browser E2E covers manual details, application state, CV preview/archive/download and the four required viewports; dashboard/feedback and availability-editor checks from sessions 4-5 remain recorded browser validations, and other views (filters, import, full settings) are not automated yet.
- The local browser E2E requires a locally installed Playwright Chromium (or `CHROMIUM_PATH`) and a free loopback port.
- Feedback signals are heuristic, derived on read and limited to role/skills/model/district from explicit decisions; they never change scores, statuses or exclusions (see `KNOWN_ISSUES.md` KI-12).
- Legacy no-profile preference fallback remains 1.0 by design; review in a later matching increment if desired.
- Telegram notifications and mailbox automation are not implemented; core operation does not depend on them.

## Immediate next priority

Milestone 1, M4, the defined Milestone 5 tasks (M5-01, M5-02) and M9-03 are complete. Preference history from the Milestone 5 description is not started.

1. Optional next milestones as priorities allow: M6-01 optional Telegram notifications (disabled by default, mocked in tests, never required for core operation), M7-02 truthful cover-letter/checklist support, M8-01 aggregate skill gaps.
2. Preference history from the Milestone 5 description remains not started; if chosen, keep it explicit and ordering-only without overriding hard exclusions.
3. M2-01 provider documentation/permission audit only with verified official sources; do not implement new providers without permission.
4. After any authorised deployment, run migrations and `npm run jobs:diagnose` with production `DATA_DIR`.

## Non-negotiable reminders

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local database without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.
- Never store or expose personal data, secrets, original descriptions or raw provider responses.
