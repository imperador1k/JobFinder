# Next session

Read in this order:

1. `AGENTS.md` and `.github/copilot-instructions.md`
2. `docs/development/CURRENT_STATE.md`
3. `docs/development/TASKS.md`
4. Latest entry in `docs/development/SESSION_LOG.md`
5. `docs/architecture/MATCHING.md`, `DISCOVERY.md`, `PRIVACY.md` as needed

## First actions

1. Run `git status --short`, `git branch --show-current` and `git log --oneline -5`. The worktree should be clean and `main` synced with `origin/main`; latest feature commit is `18f15ef test: extend local browser E2E coverage for filters, profile dates and link import` (session 13), after `894e2fe feat: Provider permission and official documentation audit` (M5-03, M6-01, M7-02, M8-01, M2-01 and M2-03), followed by a docs-only checkpoint. Preserve any new uncommitted work before editing.
2. Set the Node 24 PATH on Windows:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

3. Before any code change, inspect the specific task and run its focused tests. Session 12 verified the provider integration with:

```powershell
npx.cmd vitest run apps/server/src/modules/discovery/himalayas.test.ts apps/server/src/modules/discovery/boards.test.ts apps/server/src/modules/discovery/feeds.test.ts apps/server/src/modules/discovery/store.test.ts apps/server/src/http/discovery.test.ts apps/server/src/worker/worker.test.ts apps/server/src/modules/ingestion/privacy.test.ts apps/web/src/links.test.ts apps/server/src/database/database.test.ts --reporter=dot --maxWorkers=2
```

4. `npm run test:e2e` uses temporary synthetic data and local Chromium (default port 4311 or `E2E_PORT`; see `scripts/e2e-local.mjs`).

## Priority work

Milestone 1, M4, all defined Milestone 5 tasks, M6-01, M7-02, M8-01, M9-01 through M9-03, and M2-01/M2-03 are complete. No implementation task is currently unblocked:

1. **M3-02 — Legitimate mailbox/alert automation** remains blocked until an authorised mechanism and private user configuration are available; do not use authenticated scraping or store original email content.
2. **M9-04 — Deployment** remains blocked pending explicit user authorisation. Do not access production or migrate any production/local database before that authorisation and a verified backup.
3. No other provider is approved; any new integration requires a fresh official audit/ADR. Keep ITJobs paused.

## Constraints reminder

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local `data/jobfinder.db` without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Do not use production data or live provider/Telegram/Groq quotas in tests; keep tests offline and deterministic with mocked network calls.
- Browser E2E uses temporary synthetic data only: never point `scripts/e2e-local.mjs` at `data/`, run live providers or consume Groq quota.
- Availability date ranges are private planning data and must never override hard exclusions or be added to CVs/Groq payloads automatically.
- Feedback signals are ordering/explanations only and derived on read; never let them change match status, scores, coverage, exclusions, blocking gaps or unknown facts.
- Preference history stores only explicit validated preference snapshots (newest 50, controlled fields) and has no automatic matching/ordering effect. Restore is a normal preference update and must never bypass hard exclusions, blocking gaps or unknown facts; `MATCH_VERSION` stays 3 unless matching interpretation changes.
- Application checklist ticks and state history store only controlled codes/timestamps and never change matching, feedback or `MATCH_VERSION`. Cover-letter drafts are deterministic, grounded only in CV-visible approved profile entries and controlled vacancy facts, omit contact details, never assert unevidenced skills and are never persisted or sent automatically. No automatic application submission or recruiter messaging.
- Aggregate learnable skill gaps are derived on read in `modules/discovery/gaps.ts` from controlled codes only, without a migration or stored table. Hard-excluded opportunities never contribute learnable gaps and are reported separately by fixed category; no approved profile means no invented learnable gaps. Output contains only controlled skill codes/labels/topics, bounded counts and shares, and must never change matching, scores, ranking, feedback, application data or `MATCH_VERSION`.
- Telegram notifications are optional, disabled by default and never required for core operation. Credentials come only from process environment or private `DATA_DIR/cv/.env.telegram` (never committed, logged or exposed to the browser); daily payloads contain only aggregate counts and fixed labels; failures are isolated with bounded retries; tests mock `fetch`.
- Provider scope: Himalayas is integrated under ADR-023/024 (official API only, API `applicationLink`, visible source credit, expiry handling, private optional key, bounded refresh, controlled facts only). We Work Remotely and Landing.Jobs are rejected for persistent local storage; Adzuna remains conditional; all other new providers require a new official audit. Never use authenticated scraping, fake accounts or automatic applications; keep ITJobs paused.
- Update docs at checkpoints: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, append to `SESSION_LOG.md`, update `TEST_REPORT.md`, `KNOWN_ISSUES.md` and `DECISIONS.md` when relevant.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.

## Environment notes

- System Node is v26 and violates `engines` (`>=24 <25`). Always use Node 24.
- Full suite occasionally hits parallel timeouts/flakes in `logging.test.ts`, `processes.test.ts`, `render.test.ts` or `sources/itjobs/client.test.ts`; see `KNOWN_ISSUES.md` KI-01. Affected files pass in isolation and the full rerun passes.
- Session 12 verification passed: focused 9 files/136 tests, `npm run build`, full `npm test -- --reporter=dot` (52 files, 1862 passed, 3 skipped) and synthetic browser E2E. An earlier session 12 run with `--maxWorkers=2` passed with the same full-suite counts.
- Session 13 verification passed: `npm run test:e2e` (which runs `npm run build`) and full `npm test -- --reporter=dot` (52 files, 1862 passed, 3 skipped, ~52 s).
- Reproducible browser E2E: `npm run test:e2e` uses temporary synthetic `DATA_DIR`, the built web bundle served by the local API and local Chromium; it covers manual details, evaluation/experience/role/text filters, profile availability editor persistence with matching invariance, manual Himalayas link and synthetic `.eml` alert import with canonical `applicationLink` preservation and duplicate ignoring, application state, application checklist/cover-letter/state history, aggregate learning-plan panel, preference history/restore, local CV flows and the four viewports, and never touches `data/` or external providers.
- Migrations 0009 (`preference_history`), 0010 (`telegram_state`), 0011 (`application_state_history`, `application_checklist`) and 0012 (Himalayas refresh/expiry fields) are additive and pending the next authorised deployment; old local `data/jobfinder.db` remains unmigrated until the user explicitly authorises it.
- No production metrics have been verified. After any authorised deployment, run `npm run jobs:diagnose` with production `DATA_DIR`.
- Session 12 implemented, verified, committed and pushed M2-03 together with the earlier pending milestones; session 13 extended local browser E2E coverage and is committed as `18f15ef` with a docs-only checkpoint. Working tree is clean and `origin/main` is up to date after push. No production access, deployment or database migration was performed.
