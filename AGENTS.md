# JobFinder agent instructions

JobFinder is a private, local-first career assistant for one candidate (Miguel), focused on early-career IT opportunities in Portugal. The repository is the authoritative engineering memory. Read these files before changing anything:

1. `AGENTS.md` and `.github/copilot-instructions.md`
2. `docs/development/CURRENT_STATE.md`
3. `docs/development/TASKS.md` and `docs/development/NEXT_SESSION.md`
4. The latest entry in `docs/development/SESSION_LOG.md`
5. The relevant architecture notes in `docs/architecture/`

## Language

- Reply to the user in European Portuguese.
- Keep source code, identifiers, technical documentation and conventional commit suggestions in English.
- Do not put real personal data in public source, tests, logs, diagnostics or documentation.

## Non-negotiable constraints

- Preserve the stack: Node.js 24 LTS, TypeScript, Fastify 5, React, Vite, SQLite, better-sqlite3, Drizzle, Zod, Pino, Vitest, Playwright/Chromium and optional Groq.
- Preserve the layout: `apps/server`, `apps/web`, `packages/shared`, `scripts`, `templates`, `deploy`.
- Do not introduce Redis, RabbitMQ, Kubernetes, Elasticsearch, vector databases, microservices or paid infrastructure.
- Node 24 is mandatory (`engines: >=24 <25`). On the current Windows workstation use `C:\Users\User\AppData\Local\JobFinder\node-v24.24.0-win-x64` before system Node. System Node 26 is incompatible with the repository engine.
- The API binds only to `127.0.0.1`. Every request requires the single allowed Tailscale identity, a permitted host, and origin validation for writes. Never weaken `apps/server/src/http/access-control.ts`.
- Never expose candidate contact details, secrets, original descriptions, raw provider responses or prohibited data. Never commit databases, CVs, real emails, credentials or private profile files.
- Candidate profile v2 (`data/cv/profile.json`) is the source of truth. Never hardcode personal data in public source.
- Do not turn personal, academic, freelance or homelab experience into corporate professional employment duration.
- Missing salary, schedule, address, contract, hybrid days or experience duration must not automatically remove a relevant junior opportunity. Unknown stays unknown.
- Confirmed hard incompatibilities override scores and recommendations.
- Scores are not probabilities of employment or hiring.
- Groq is optional and explicit opt-in. Never use production quota in tests; AI never overrides hard exclusions or invents qualifications.
- Telegram is optional, disabled by default, never required for core operation, and mocked in tests.
- No automatic application submission, recruiter messaging, fake accounts or authenticated platform browsing/scraping.
- The ITJobs importer remains paused until processing permission is resolved. Do not run `npm run jobs:import`.

## Commands

Set the Node 24 PATH first on this workstation:

```powershell
$env:Path = "$env:LOCALAPPDATA\JobFinder\node-v24.24.0-win-x64;$env:Path"
```

| Command | Purpose |
|---|---|
| `npm test` | Compile and run the full Vitest suite |
| `npm run build` | Type-check and build the production web bundle |
| `npm run check` | Build and run all tests |
| `npm run test:e2e` | Build and run local synthetic-data browser E2E (manual details, application state, CV, 4 viewports); needs local Chromium and a free port (default 4311, `E2E_PORT` override) |
| `npm run db:migrate` | Apply migrations (stop API/worker first) |
| `npm run jobs:diagnose` | Read-only privacy-safe diagnosis; supports `-- --json` |
| `npm run db:backup` | Create and verify a SQLite backup |
| `npm run groq:check` | Optional explicit Groq connectivity check |
| `npm run telegram:check` | Optional explicit Telegram configuration check and fixed test message |

Run targeted tests after each increment and the full suite at milestones. Never remove failing tests or weaken assertions.

## Working method

1. Inspect Git status and preserve legitimate uncommitted work. Never reset, discard or silently overwrite it.
2. Check `docs/development/CURRENT_STATE.md` and `TASKS.md` before choosing work.
3. Implement the highest-priority incomplete task in `NEXT_SESSION.md`, following the priority order in `MASTER_PLAN.md`.
4. Do not ask questions answerable from the repository.
5. Checkpoint frequently and before ending: update `CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md`, `TEST_REPORT.md`, `KNOWN_ISSUES.md`, `DECISIONS.md` when relevant, and append to `SESSION_LOG.md`.
6. Do not commit, push, merge, deploy or modify the production server without explicit authorisation.

## Matching invariants

- Matching is derived from stored details on every read. Bump `MATCH_VERSION` in `apps/server/src/modules/discovery/match.ts` when interpretation changes; no schema migration is required.
- Blocking gaps: unknown role, unknown seniority, unknown mandatory experience, unknown work model, unknown office district for hybrid/on-site roles, and remote hiring in Portugal unconfirmed. They produce `review_required` or `incomplete`, never a confirmed recommendation.
- Informational gaps: salary, hours, schedule, contract and finalist preference. They lower coverage and add questions but do not remove a suitable junior role from best matches.
- Confirmed exclusions: senior/leadership, mandatory 4+ years, unpaid work, confirmed below-minimum pay, mandatory rotating/night/regular on-call, work model outside preferences, remote not allowed from Portugal, office district outside preferences, refusal of finalists.
- Mid-level roles are `stretch`, never best matches. Unknown seniority is `review_required`.
- Evidence tiers with an approved profile: professional 1.0 > profile skill 0.8 > public project/experience 0.6 > preference-only interest 0.3. Preference-only skills never outrank project or professional evidence.
- A confirmed role outside preferences is never `recommended` or `good_match`; it becomes `not_recommended` while remaining inspectable.
- The 40 matching acceptance scenarios live in `apps/server/src/modules/discovery/acceptance.test.ts` and must be preserved.

## Persistent documentation

- `docs/development/MASTER_PLAN.md`: long-term milestones and priority order.
- `docs/development/CURRENT_STATE.md`: concise verified snapshot (target 100-150 lines).
- `docs/development/TASKS.md`: backlog with stable IDs and statuses.
- `docs/development/SESSION_LOG.md`: append-only session history.
- `docs/development/DECISIONS.md`: ADR-style decisions.
- `docs/development/KNOWN_ISSUES.md`: open defects, risks and limitations.
- `docs/development/TEST_REPORT.md`: verified command results.
- `docs/development/PROVIDERS.md`: provider permission and integration matrix.
- `docs/development/DEPLOYMENT.md`: safe deployment, backup and recovery notes.
- `docs/development/NEXT_SESSION.md`: exact resume instructions.
- `docs/architecture/{OVERVIEW,MATCHING,DISCOVERY,PRIVACY}.md`: system design.
