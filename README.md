# JobFinder

JobFinder is a personal job search tool for Portugal. It checks public listings, explains how they match a candidate's preferences and generates a one-page CV for manual review. Only the candidate submits applications.

[Guia de instalação em português](COMEÇAR.md) · [Download ZIP](https://github.com/imperador1k/JobFinder/archive/refs/heads/main.zip)

![JobFinder with fictional listings showing a recommended role and another needing review](docs/images/jobfinder.png)

*Example screen with fictional listings. Run the app locally to search and review real opportunities.*

**TypeScript · Node.js 24 · Fastify · React · SQLite · Drizzle ORM · Playwright**

- **Discovery** — Check six employers on SmartRecruiters or extract supported links from saved email alerts in the browser. The original email stays on the device.
- **Matching** — Review evidence and unanswered questions separately. Missing pay or work hours cannot earn points. [Scoring rules](#reading-a-match)
- **CVs** — Generate an A4 PDF from approved profile entries, with an optional photo. The renderer runs offline. [Setup](#local-cv-generator)
- **Reliability** — The worker runs independently from the API. A database lease prevents overlapping searches, and repeated imports preserve manual edits.

The separate ITJobs integration remains paused pending clarification of processing permissions. The app does not sign in to LinkedIn or access an inbox.

## How the paused ITJobs importer handles a listing

1. The [importer](apps/server/src/modules/ingestion/import-source.ts) processes a page at a time. It extracts structured facts in memory using a fixed vocabulary.
2. The [storage layer](apps/server/src/modules/ingestion/save-listing.ts) uses source identifiers to recognise repeated listings. It keeps structured facts and canonical links, discarding the original title, company name and description.
3. [Privacy tests](apps/server/src/modules/ingestion/privacy.test.ts) put fictional personal details into listings and check that they stay out of storage and logs.

## Design notes

- [Architecture and design](docs/superpowers/specs/2026-12-10-jobfinder-design.md)
- [Phase 0 plan](docs/superpowers/plans/2026-12-10-phase-0-foundation.md)
- [Phase 1: what is known about ITJobs, and decisions](docs/superpowers/plans/2026-12-10-phase-1-job-ingestion.md)

## How it fits together

```text
browser -> Tailscale Serve (Vite in development) -> API on 127.0.0.1:4310 -+
                                                                           +-> SQLite
                                                    worker ----------------+
```

The API and the worker are separate processes. If the worker stops, the API keeps answering and the page shows it.

## Setup

Requires Node 24; `.node-version` has the exact version used for testing.

```sh
npm ci
npm run dev
```

Then open http://127.0.0.1:5173. Opening port 4310 directly answers 401, because requests need an identity that the proxy adds.

On Windows, Controlled Folder Access can stop Node from writing inside `Documents`. Errors such as `ENOENT` while creating files there are the sign. Allow your Node 24 program in Windows Security, or keep the repository outside protected folders.

## Finding jobs

1. Open **Preferências** to choose roles, skills, districts, work models, years of professional experience, class times and travel time. A zero commute leaves non-remote travel unconfirmed. Personal projects count as skills only.
2. **Pesquisar vagas** requests Portugal postings from the public SmartRecruiters API for BoschGroup, Devoteam, NatixisInPortugal, AlterSolutions, Devexperts and Eurofins (up to ten pages of 100 per employer, with a 15-second deadline per employer). A title must match a role or technology. These are leads, and some may have closed. The app does not fetch full descriptions. If a board fails, the other results remain available. Use the same button to retry. On corporate networks with HTTPS_PROXY, Node 24 may require NODE_USE_ENV_PROXY=1.
3. **+ Adicionar** accepts up to 100 direct job links from LinkedIn, Net-Empregos, Indeed and those six boards, including links inside one .eml alert (2 MB maximum). The browser parses the email locally without rendering HTML. Tracking redirects are intentionally skipped. Only supported source codes and IDs are submitted. Check that the generated link opens the original listing, especially when a site requires a slug.
4. Use **Editar condições** to confirm the role, qualifications, pay, schedule and other details. Confirm minimum pay manually using the applicable hours, region, pay period and gross base. The app does not determine legal minimums. A reference is unique per source and ID. Reimporting preserves edits and decisions. Reposts and cross-site duplicates are possible. Changing the tracking state never submits an application.
5. The optional daily search runs inside the existing worker on the first heartbeat at or after 07:00 Europe/Lisbon. It is off by default. A manual search that day also counts. The worker must be running. No background service is installed. There is one attempt per day including partial failures. A 60-second lease prevents concurrent refreshes. The interface refreshes every 30 seconds.

### Reading a match

The backend weighs role and skills (30), seniority, final-year eligibility and professional experience (20), hours and travel (20), location and working model (15), and contract and pay (15). Coverage is the sum of weights assessed. A score uses only that coverage, requires a known role and at least 60 points of coverage, and is hidden on exclusions. A score is not a probability. Unanswered questions prevent recommendations. The starting thresholds are 85 for recommended and 65 for good. Excluded entries are accessible in the evaluation filter.

January and February are treated as an exam period when selected for the opportunity. Check the actual exam dates. A theoretical class overlap requires review. Travel after work that conflicts with practical classes needs negotiation. On-call and shifts are exclusions only when explicitly marked as regular mandatory on-call or mandatory rotating shifts. Inferred labels are editable and can be wrong.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Compiles, migrates and starts everything with automatic reload |
| `npm run check` | Compiles, builds the page and runs all tests |
| `npm test` | Compiles and runs all tests |
| `npm run db:migrate` | Updates the database. Stop the API and the worker first |
| `npm run db:generate` | Creates a migration after changing `schema.ts` |
| `npm run itjobs:check` | Checks the ITJobs key with the list of places, which has no job data. Saves nothing |
| `npm run jobs:import` | Imports every ITJobs listing as fixed values. **Paused:** it refuses to run |

## Importing jobs

1. Request a free read-only key at https://www.itjobs.pt/api. It arrives by email.
2. Create a file named `.env` in this folder with one line: `ITJOBS_API_KEY=` followed by the key. Git ignores this file.
3. Run `npm run itjobs:check`. It reads no job data while imports are paused.
4. After the pause: `npm run db:migrate`, then `npm run jobs:import`.

The last log line of an import has the number of listings created, updated, unchanged and rejected. The tests never contact ITJobs.

## Configuration

Development needs none, apart from the key above. [.env.example](.env.example) explains every setting. Only the two ITJobs commands read `.env`; everything else comes from the process environment.

## Rules worth knowing

- **Access:** every request must carry the one allowed Tailscale login. This cannot be turned off, and the API always listens on `127.0.0.1` only. See `apps/server/src/http/access-control.ts`.
- **Logs** come only from `createLogger`, which keeps identities and raw requests out at every level.
- **Only fixed values from listings are stored:** codes, bounded numbers and dates. Titles, companies and texts are read in memory and dropped, because they can name people.
- **Salaries** are stored as published, always with their currency and period. ITJobs amounts are per year.
- **Not stated is not a fact:** values that a source fills in by itself are stored as `unknown` or empty.
- **Database writes** go through `writeTransaction`, which must stay short and synchronous.
- **Migrations** run only through `npm run db:migrate` (or `npm run dev`, before anything starts). The API and the worker refuse to start on a different schema version, with exit code 78.

## Local CV generator

For a fresh install, copy `templates/profile.example.json` to `data/cv/profile.json` and replace every example with verified details before using it. Never overwrite an existing profile.

Choose **Gerar CV em PDF** on a vacancy and select **Descarregar CV**. The download uses your local profile and runs on demand. Set CHROMIUM_PATH before starting the API if using a system browser. The API generates one document at a time in memory and never submits it.

Use Node 24 and run `npm ci`. Set `CHROMIUM_PATH` to an installed Chromium executable or install the matching browser with `npx playwright-core install chromium`. After migration and import, run `npm run cv -- LinkedIn:12345` with the actual source and ID from a card. Append `--photo` to use a JPEG. This explicit command creates a draft even for an incomplete opportunity. Nothing is submitted.

Under the configured data directory (default `data/`), keep `cv/profile.json` and optionally `cv/photo.jpg` private. See `apps/server/src/modules/cv/template.ts` for the strict profile schema and its test for a fictional example. Each headline, skill group and project has tags from the role and technology lists. Include at least one generic headline. An optional headline target such as `LinkedIn:12345` restricts company-specific wording to that exact vacancy.

The generator ranks existing entries by role and skills, selects up to four projects and uses only approved profile wording. Unknown skills are never added. The browser has scripts and network disabled. A draft exceeding one page is rejected. Review the output in the same private directory. Regenerating replaces the same draft, so keep a separate copy of the version submitted. By default no AI provider is called.

### Optional Groq project selection

The web form offers **Usar a Groq para selecionar projetos**, off by default. Create a private file `data/cv/.env.groq` beside `profile.json` with one line `GROQ_API_KEY=your_key_here`. Keep it out of Git and restrict it to your user. The server also accepts GROQ_API_KEY in its environment. Never set a VITE_ key.

With a known role or skill and at least two projects, each opted-in download can make one request to Groq with the role, skill codes and lists of project tags. These tags reveal technical interests. No free text, photo, employer, IDs or contact details go into the prompt. The model can only select and order existing projects. The server rejects invented text, duplicates and invalid indices. Missing configuration, an eight-second timeout, rate limits or invalid answers trigger local selection. The download message reports which method ran. Job scores, the worker and the CLI stay local.
