# JobFinder 3.0 — Master Plan

This plan is the working map for JobFinder 3.0. It is maintained in the repository so that every session starts from the same verified context. Detailed current status belongs in [CURRENT_STATE.md](CURRENT_STATE.md); only this file describes the long-term sequence.

## Product direction

JobFinder is a private, local-first career assistant for one candidate (Miguel), targeted at early-career IT opportunities in Portugal. It discovers public vacancies, extracts only controlled facts, explains fit with explicit evidence and unanswered questions, helps prepare truthful application material, and tracks the candidate's own actions. It never submits applications, messages recruiters, creates accounts or scrapes authenticated platforms.

The candidate profile v2 (`data/cv/profile.json`) is the source of truth. Hard exclusions always override scores. Unknown facts stay unknown and are shown as questions or review states. Groq and Telegram remain optional, explicit opt-in integrations; the core works without them.

## Constraints that do not change

- Stack: Node.js 24 LTS, TypeScript, Fastify 5, React, Vite, SQLite, better-sqlite3, Drizzle, Zod, Pino, Vitest, Playwright/Chromium and optional Groq.
- Layout: `apps/server`, `apps/web`, `packages/shared`, `scripts`, `templates`, `deploy`. No Redis, queues requiring infrastructure, vector databases or paid services.
- API binds only to `127.0.0.1`; every request requires the single allowed Tailscale identity, a permitted host and origin checks for writes.
- Privacy: never persist or expose contact details, secrets, original descriptions, raw provider responses or prohibited data in logs, tests, Git or diagnostics.
- Matching is derived from stored facts on every read. Algorithm changes do not require a schema migration.
- The ITJobs importer stays paused until processing permission is clarified.
- No automatic application submission, recruiter messaging, fake accounts or authenticated browsing/scraping.

## Milestones and priority order

### Milestone 0 — Continuity and verified baseline

Goal: future sessions resume without rediscovering the repository.

Deliverables: persistent agent instructions, development documentation, architecture notes, verified test/build baseline, known issues, provider matrix, deployment notes and checkpoint log.

Status: documentation set established in this session. Acceptance coverage, evidence semantics and baseline verification continue as the first Milestone 1 increment.

### Milestone 1 — Recommendation quality

Goal: trustworthy, explainable, junior-first recommendations.

Deliverables:
- 40 matching acceptance scenarios preserved as regression tests.
- Evidence tiers: professional > approved profile skill > public project/experience evidence > preference-only interest. Preference-only skills never outrank project or professional evidence.
- Confirmed role mismatch never becomes a recommendation even with a high score.
- Unknown work model, unknown office district for hybrid/on-site roles, unknown seniority, unknown mandatory experience and remote hiring outside Portugal remain blocking confirmation gaps.
- Informational gaps (salary, hours, schedule, contract, finalist preference) reduce coverage but do not remove suitable junior roles from best matches.
- Clearer explanations of positive evidence, missing facts and exclusions.
- Synthetic benchmarks, stale-recommendation tests and privacy-safe diagnostics (`npm run jobs:diagnose`).

Status: Milestone 1 deliverables complete in session 2 (40 scenarios, evidence/location v3, stale-recommendation and full-description synthetic fixtures, provider failure/dedup tests, explanation polish and browser layout validation). Next unblocked work: M4-01 or M5-01; the M2 provider audit remains blocked until official documentation and permission are verified.

### Milestone 2 — Discovery expansion

Goal: broaden legitimate coverage without weakening privacy or permission hygiene.

Deliverables: verify official API documentation, terms, rate limits, authentication and storage rights for each new provider before implementation. Keep failed providers isolated. Never add authenticated scraping. ITJobs remains paused.

Status: M2-01 official-source audit completed in session 11 (ADR-023), followed by the Himalayas-only M2-03 adapter in session 12 (ADR-024). It uses the official public API, retains controlled facts and validated `applicationLink` only, credits Himalayas visibly, observes bounded refresh/retry limits, and expires/marks closed listings without losing manual state. Adzuna remains conditional; We Work Remotely and Landing.Jobs are rejected for persistent local storage; other candidates remain unverified/not ready. ITJobs remains paused.

### Milestone 3 — Alert and email ingestion

Goal: capture opportunities from the candidate's own alerts through an authorised local mechanism.

Deliverables: local `.eml` extraction is supported in the browser (M3-01) and automatically in the worker via the local `DATA_DIR/alerts/` drop folder (M3-02). Message content stays local, is never logged or stored, and `.eml` files are deleted immediately after extracting supported vacancy links.

Status: Milestone 3 deliverables (M3-01 and M3-02) are complete.

### Milestone 4 — Dashboard, reports and daily workflow

Goal: make the daily review fast and clear.

Deliverables: prominent confirmed matches, clearly separated promising/review items, stale-analysis visibility, progress summaries, and reports that never leak private fields.

Status: M4-01 aggregate daily review summary/stale-analysis visibility and M4-02 four-viewport browser validation are complete (session 3).

### Milestone 5 — Personalisation and feedback

Goal: learn from the candidate's own decisions without inventing facts.

Deliverables: editable availability by date range, preference history, and feedback signals that influence ordering but never override hard exclusions.

Status: M5-01 editable availability by date range (session 4), M5-02 feedback signals (session 5) and M5-03 explicit preference history/restore (session 7) are complete.

### Milestone 6 — Notifications

Goal: optional reminders outside the dashboard.

Deliverables: Telegram disabled by default, opt-in, mocked in tests, never required for core operation.

Status: M6-01 optional Telegram daily aggregate notifications are complete (session 8): private opt-in configuration, fixed aggregate payload, additive `telegram_state` migration 0010, bounded retries, worker failure isolation and `npm run telegram:check`.

### Milestone 7 — Application preparation and tracking

Goal: support truthful, manual applications.

Deliverables: tailored CV review and archive (already present), cover-letter support where truthful, application checklist and status history. No automatic submission.

Status: M7-01 structured profile v2/archived CV versions and M7-02 truthful cover-letter drafts, manual application checklist and status history are complete (session 9). Cover-letter drafts are deterministic and manual-review only; no automatic submission.

### Milestone 8 — Career development

Goal: turn repeated gaps into a learning plan.

Deliverables: aggregate skill gaps from real opportunities, suggested learning topics, and separation between learnable gaps and hard exclusions.

Status: M8-01 aggregate learnable skill gaps is complete (session 10): read-derived from controlled codes with approved-profile evidence, deterministic topics/counts/shares, separate confirmed hard-exclusion counts, no storage/migration and no matching/ranking effect; sidebar aggregate panel and synthetic E2E coverage.

### Milestone 9 — Final validation and release discipline

Goal: confidence before any authorised deployment.

Deliverables: full test suite, browser checks at 375/390/768/1440 px, migration tests on synthetic databases, backup/restore verification and a clear deployment checklist. Deployment always requires explicit authorisation.

Status: M9-01 full suite, M9-02 synthetic migration/backup tests and M9-03 reproducible local browser E2E (`npm run test:e2e`) are complete; session 13 extended E2E coverage to filters, profile availability editor and manual/`.eml` import. M9-04 authorised deployment remains blocked pending explicit user authorisation.

## Working rules for each session

1. Read `AGENTS.md`, `.github/copilot-instructions.md`, `docs/development/CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md` and the latest `SESSION_LOG.md` entry.
2. Inspect Git status and preserve legitimate uncommitted work.
3. Run targeted tests after each increment; run the full suite at milestones. Never weaken assertions to make a test pass.
4. Update `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md` and append to `SESSION_LOG.md` at checkpoints and before ending.
5. Record decisions in `DECISIONS.md`, defects in `KNOWN_ISSUES.md` and verification results in `TEST_REPORT.md`.
6. Do not commit, push, merge, deploy or touch production without explicit authorisation.
