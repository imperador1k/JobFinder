# Next session

Read in this order:

1. `AGENTS.md` and `.github/copilot-instructions.md`
2. `docs/development/CURRENT_STATE.md`
3. `docs/development/TASKS.md`
4. Latest entry in `docs/development/SESSION_LOG.md`
5. `docs/architecture/MATCHING.md`, `DISCOVERY.md`, `PRIVACY.md` as needed

## First actions

1. Run `git status --short`, `git branch --show-current` and `git log --oneline -5`. Preserve uncommitted M5-02 and M9-03 work; latest commit is `a2677d9 feat: add editable availability date ranges` and no commit was made for M5-02 or M9-03.
2. Set the Node 24 PATH on Windows:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

3. Run focused tests before editing:

```powershell
npx.cmd vitest run packages/shared/src/candidate.test.ts apps/server/src/http/profile.test.ts apps/server/src/modules/discovery/feedback.test.ts apps/server/src/modules/discovery/store.test.ts apps/server/src/modules/discovery/review.test.ts apps/server/src/modules/discovery/acceptance.test.ts apps/server/src/modules/discovery/match.test.ts apps/server/src/modules/discovery/synthetic-descriptions.test.ts apps/web/src/search.test.ts --reporter=dot
```

4. Optional reproducible browser check after `npm run build`: `npm run test:e2e` (temporary synthetic data, local Chromium, default port 4311 or `E2E_PORT`; see `scripts/e2e-local.mjs`).

## Priority work

Milestone 1, M4, the defined Milestone 5 tasks (M5-01, M5-02) and M9-03 are complete. Preference history from the Milestone 5 description is not started. Choose the next highest-priority unblocked task:

1. **Optional milestones as priorities allow.** M6-01 optional Telegram notifications (disabled by default, mocked in tests, never required for core operation), M7-02 truthful cover-letter/application checklist, M8-01 aggregate learnable skill gaps.
2. **Preference history from Milestone 5** if chosen next. Keep it explicit and ordering-only; never override hard exclusions, blocking gaps or unknown facts, and record an ADR plus synthetic tests.
3. **M2-01 - Provider permission and documentation audit.** Research official API/feed docs and terms for candidate providers, record decisions in `DECISIONS.md` and `PROVIDERS.md`. Do not implement a provider without verified official documentation, permission and offline synthetic tests. Keep ITJobs paused.

## Constraints reminder

- Do not commit, push, merge, deploy or touch production without explicit authorisation.
- Do not migrate the old local `data/jobfinder.db` without user intent.
- Keep the 40 acceptance scenarios intact; add tests rather than removing them.
- Do not use production data or live provider quotas in tests; keep tests offline and deterministic.
- Browser E2E uses temporary synthetic data only: never point `scripts/e2e-local.mjs` at `data/`, run live providers or consume Groq quota.
- Availability date ranges are private planning data and must never override hard exclusions or be added to CVs/Groq payloads automatically.
- Feedback signals are ordering/explanations only and derived on read; never let them change match status, scores, coverage, exclusions, blocking gaps or unknown facts.
- Update docs at checkpoints: `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, append to `SESSION_LOG.md`, update `TEST_REPORT.md`, `KNOWN_ISSUES.md` and `DECISIONS.md` when relevant.
- Preserve loopback-only binding, Tailscale identity checks, origin validation and privacy controls.

## Environment notes

- System Node is v26 and violates `engines` (`>=24 <25`). Always use Node 24.
- Full suite occasionally hits parallel timeouts in `logging.test.ts`/`processes.test.ts` or timing assertions in `itjobs/client.test.ts`; see `KNOWN_ISSUES.md` KI-01.
- The last full run passed cleanly: 47 files, 1809 passed, 3 skipped (~47.0 s).
- Reproducible browser E2E: `npm run test:e2e` uses temporary synthetic `DATA_DIR`, the built web bundle served by the local API and local Chromium; it never touches `data/` or external providers.
- No production metrics have been verified. After any authorised deployment, run `npm run jobs:diagnose` with production `DATA_DIR`.
