# Copilot instructions for JobFinder

Follow `AGENTS.md` at the repository root. The short version:

- JobFinder is a private, local-first career assistant for early-career IT roles in Portugal. Keep the Node.js 24 + TypeScript + Fastify + React + SQLite/Drizzle stack and the existing workspace layout.
- Read `docs/development/CURRENT_STATE.md`, `TASKS.md`, `NEXT_SESSION.md` and the latest `SESSION_LOG.md` entry before changing code.
- Communicate with the user in European Portuguese. Write code, identifiers, technical docs and commit suggestions in English.
- Privacy is mandatory: never store or expose contact details, secrets, original job descriptions, raw provider responses or candidate personal data. API stays loopback-only with Tailscale identity and origin checks.
- Candidate profile v2 is the source of truth. Never invent experience or turn projects/homelab/freelance into corporate professional years.
- Matching is derived on every read. Keep the 40 acceptance scenarios in `apps/server/src/modules/discovery/acceptance.test.ts`. Unknown facts stay unknown; missing pay/schedule/contract never removes a suitable junior role; confirmed hard exclusions override scores.
- Preference-only skills are weaker than project and professional evidence. A confirmed role outside preferences is never recommended. Unknown work model or unknown office district for hybrid/on-site roles blocks confirmation.
- Groq is optional and explicit opt-in; Telegram is optional, disabled by default and mocked in tests. ITJobs imports stay paused.
- No automatic application submission, recruiter messaging, fake accounts or authenticated scraping.
- Never commit, push, merge, deploy or touch production without explicit authorisation. Never weaken tests to make them pass.
- On this workstation, put `%LOCALAPPDATA%\JobFinder\node-v24.24.0-win-x64` first in `PATH`; system Node 26 violates the repository engine.
- Update the development docs at checkpoints and before ending a session.
