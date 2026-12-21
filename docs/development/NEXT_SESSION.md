# Next session

Read in this order:

1. `AGENTS.md` and `.github/copilot-instructions.md`
2. `docs/development/CURRENT_STATE.md`
3. `docs/development/TASKS.md`
4. Latest entry in `docs/development/SESSION_LOG.md`
5. `docs/architecture/MATCHING.md`, `DISCOVERY.md`, `PRIVACY.md` as needed

## First actions

1. Run `git status --short`, `git branch --show-current` and `git log --oneline -5`. Preserve uncommitted M4-01 and M5-01 work; no commit was made so far.
2. Set the Node 24 PATH on Windows:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

3. Run focused tests before editing:

```powershell
npx.cmd vitest run packages/shared/src/candidate.test.ts apps/server/src/http/profile.test.ts apps/server/src/modules/discovery/store.test.ts apps/server/src/modules/discovery/review.test.ts apps/server/src/modules/discovery/acceptance.test.ts apps/server/src/modules/discovery/match.test.ts apps/server/src/modules/discovery/synthetic-descriptions.test.ts apps/web/src/search.test.ts --reporter=dot
```

## Priority work

Milestone 1, M4-01 and M5-01 are complete. Choose the next highest-priority unblocked task:

1. **M5-02 - Feedback signals without overriding hard exclusions.** Use the candidate's own decisions and feedback to influence ordering or explanations only; hard exclusions, blocking gaps and unknown facts must remain unchanged. Keep tests synthetic and offline.
2. **M2-01 - Provider permission and documentation audit.** Research official API/feed docs and terms for candidate providers, record decisions in `DECISIONS.md` and `PROVIDERS.md`. Do not implement a provider without verified official documentation, permission and offline synthetic tests. Keep ITJobs paused.
3. **Broader browser E2E coverage (M9-03).** Automate or repeat local Playwright checks for manual details, application state and CV flow using temporary synthetic data only. Never claim browser validation without running it.

## Constraints reminder

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local `data/jobfinder.db` without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Do not use production data or live provider quotas in tests; keep tests offline and deterministic.
- Availability date ranges are private planning data and must never override hard exclusions or be added to CVs/Groq payloads automatically.
- Update docs at checkpoints: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, append to `SESSION_LOG.md`, update `TEST_REPORT.md`, `KNOWN_ISSUES.md` and `DECISIONS.md` when relevant.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.

## Environment notes

- System Node is v26 and violates `engines` (`>=24 <25`). Always use Node 24.
- Full suite occasionally hits parallel timeouts in `logging.test.ts`/`processes.test.ts`; see `KNOWN_ISSUES.md` KI-01.
- The last full run passed: 46 files, 1804 passed, 3 skipped.
- Browser layout/flow validation (dashboard and M5-01 profile availability editor) used a temporary synthetic `DATA_DIR`, API on 4310 and Vite on 5173; no real data was touched.
- No production metrics have been verified. After any authorised deployment, run `npm run jobs:diagnose` with production `DATA_DIR`.
