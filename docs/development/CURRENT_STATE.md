# Current state

Last verified: 2026-12-21 (session 2). This is the concise snapshot; detailed history is in `SESSION_LOG.md`, decisions in `DECISIONS.md`, and backlog in `TASKS.md`.

## Repository and environment

- Branch: `main`.
- Baseline commit at session start: `3c35a41 feat: surface promising junior roles and add Remotive discovery`.
- Working tree contains uncommitted Milestone 1 changes (matching v3, tests, dashboard explanations and persistent docs); check `git status` before continuing.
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
- Candidate profile: structured profile v2 at `data/cv/profile.json` is the source of truth; legacy migration is supported without inventing facts.
- CV workflow: offline Chromium PDF rendering, deterministic local selection, optional Groq selection/assisted writing, archived CV versions with status.
- Dashboard: "Para mim" combines confirmed best matches and promising review-needed roles; filters, manual condition editing, CV history and application state are present.
- Optional integrations: Groq is explicit opt-in and budgeted; Telegram is not implemented and stays optional/disabled by default; ITJobs importer remains paused.
- Access: API binds only to `127.0.0.1`; requests require the allowed Tailscale login, permitted host, and origin validation for writes.
- Diagnostics: `npm run jobs:diagnose` is read-only, privacy-safe and supports `-- --json`.

## Repository map

- `apps/server`: Fastify API, worker, database schema/migrations, discovery adapters, fact extraction, matching, analysis queue, CV generation and diagnostics.
- `apps/web`: React/Vite dashboard, filters, profile editor, link/email import, CV history and application state.
- `packages/shared`: Zod schemas and domain contracts (profile v2, discovery details, preferences, match).
- `scripts`, `templates`, `deploy`: local start/dev orchestration, example/CV templates and backup service templates.
- `docs/architecture`: overview, matching, discovery and privacy design.
- `docs/development`: plan, state, tasks, session log, decisions, known issues, tests, providers, deployment and next-session notes.

## Useful commands

Set Node 24 first on Windows:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

- `npm test`: compile and run the full Vitest suite.
- `npm run build`: type-check and build the production web bundle.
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

## Verification in this session

- `npm run build`: passed; 139 modules, JS 399.11 kB (120.35 kB gzip), CSS 7.28 kB (2.34 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip).
- Full `npm test -- --reporter=dot`: passed; 45 files, 1797 passed, 3 skipped, duration ~46.3 s.
- Targeted new tests: store + synthetic descriptions 11 passed; web search tests 12 passed.
- `git diff --check`: clean.
- No commits, pushes, merges or deployments were performed.

## Known limitations and blocked work

- Full suite occasionally times out under parallel load in `logging.test.ts` and `processes.test.ts`; both pass in isolation (see `KNOWN_ISSUES.md` KI-01).
- Production metrics and production diagnosis remain unverified until an authorised deployment runs migrations and diagnostics with production `DATA_DIR`.
- New provider integrations are blocked pending verified official documentation, credentials and permission.
- Mailbox/alert automation is blocked pending a legitimate authorised mechanism and private user configuration.
- Broader browser E2E flows (profile edit, CV generation, application state) are not yet automated; only dashboard layout/explanations were browser-validated in this session.
- Legacy no-profile preference fallback remains 1.0 by design; review in a later matching increment if desired.
- Telegram notifications and mailbox automation are not implemented; core operation does not depend on them.

## Immediate next priority

1. M4-01: daily review summary and stale-analysis visibility (unblocked, privacy-safe).
2. M5-01: editable availability by date range (profile/shared schema + additive migration if persisted; test with synthetic DB).
3. M2-01: provider documentation/permission audit only with verified official sources; do not implement new providers without permission.
4. After any authorised deployment, run migrations and `npm run jobs:diagnose` with production `DATA_DIR`.

## Non-negotiable reminders

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local database without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.
- Never store or expose personal data, secrets, original descriptions or raw provider responses.
