# JobFinder

JobFinder is a personal job search tool for Portugal. It checks public listings, explains how they match a candidate's preferences and generates a one-page CV for manual review. Only the candidate submits applications.

[Guia de instalação em português](COMEÇAR.md) · [Download ZIP](https://github.com/imperador1k/JobFinder/archive/refs/heads/main.zip)

![JobFinder with fictional listings showing a recommended role and another needing review](docs/images/jobfinder.png)

*Example screen with fictional listings. Run the app locally to search and review real opportunities.*

**TypeScript · Node.js 24 · Fastify · React · SQLite · Drizzle ORM · Playwright**

- **Discovery** — Search across SmartRecruiters, Greenhouse, public Ashby boards, [Jobicy](https://jobicy.com), [Remotive](https://remotive.com) and [Himalayas](https://himalayas.app) by role or extract supported links from saved email alerts in the browser. Himalayas listings use its public API, preserve its official application link and show source attribution; descriptions and raw feed data are discarded. The original email stays on the device.
- **Dashboard** — The initial “Para mim” view combines confirmed good matches with technically relevant vacancies that need confirmation; those promising vacancies remain clearly distinct from confirmed recommendations.
- **Matching** — Review evidence and unanswered questions separately. Missing pay or work hours cannot earn points. [Scoring rules](#reading-a-match)
- **CVs** — Generate an A4 PDF from approved profile entries, with an optional photo. The renderer runs offline. [Setup](#local-cv-generator)
- **Applications** — Prepare each application manually with a truthful checklist, status history and a local cover-letter draft grounded only in the approved profile and controlled vacancy facts. No contact details are inserted and nothing is submitted automatically.
- **Learning plan** — See aggregate learnable skill gaps from relevant vacancies against approved profile evidence, with suggested study topics separated from confirmed hard exclusions. It only suggests topics, is not an employment guarantee and never changes scores, exclusions or rankings.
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

With Node.js 24 and npm, run the following command at the repository root.

```sh
npm start
```

On first launch, the local starter installs locked dependencies with npm ci, checks Chromium for PDF generation, applies database migrations and launches the API, worker and local web interface. It repeats dependency installation after a lockfile or runtime change. Set CHROMIUM_PATH to use an existing browser. Internet access is needed for installation and live searches. Keep this local development setup on loopback.

Then open http://127.0.0.1:5173. Opening port 4310 directly answers 401, because requests need an identity that the proxy adds.

On Windows, Controlled Folder Access can stop Node from writing inside `Documents`. Errors such as `ENOENT` while creating files there are the sign. Allow your Node 24 program in Windows Security, or keep the repository outside protected folders.

## Finding jobs

1. Open **Preferências** to choose roles, skills, districts, work models, years of professional experience, class times and travel time. A zero commute leaves non-remote travel unconfirmed. Personal projects count as skills only.
2. **Pesquisar vagas** checks the public feeds below. The worker uses the same sources. New results initially show your preferred roles across all employers. **Para mim** shows confirmed recommendations and relevant jobs with eligibility still to confirm; use **Melhores correspondências** for confirmed good or recommended matches only, or **Promissoras** to inspect the review-needed subset. Pick a specific function to update the three portal shortcuts, or choose **Todas as funções** to see other roles. **Função por confirmar** includes ambiguous titles. The text filter accepts several terms in any order, such as `junior linux`. Preferences and searches stay local until you click a portal link, which passes search terms to that portal. Progression, 4+ years, incomplete information and exclusions remain separately inspectable. A required-experience filter combines with evaluation, role, state, text and closed-job filters. Preferred and optional experience never count as mandatory, and unanalysed years remain unconfirmed. Each card shows extracted required, preferred, optional or unconfirmed experience.
3. **+ Adicionar** recognises up to 100 direct job links from LinkedIn, Net-Empregos, Indeed, Jobicy, Remotive, Himalayas and supported Greenhouse and SmartRecruiters employers. The browser can extract links from one .eml alert (2 MB maximum). Review the recognised links before saving. Tracking parameters and redirects are discarded. Supported job URLs can include an identifying slug. Unknown sources are skipped.
4. Use **Editar condições** to confirm the role, qualifications, pay, schedule and other details. Confirm minimum pay manually using the applicable hours, region, pay period and gross base. The app does not determine legal minimums. A reference is unique per source and ID. Reimporting preserves edits and decisions. Reposts and cross-site duplicates are possible. Changing the tracking state never submits an application.
5. The optional daily search runs inside the existing worker on the first heartbeat at or after the configured time in Europe/Lisbon. It is off by default. By default, a manual search never suppresses the scheduled search; an optional preference lets a manual search after the scheduled time count for that day. A manual search before the scheduled time never suppresses it. The worker must be running. No background service is installed. There is one scheduled attempt per day including partial failures. A 60-second lease prevents concurrent refreshes. The interface refreshes every 30 seconds.

### Automatic sources

- [Remotive](https://github.com/remotive-com/remote-jobs-api) provides a public, unauthenticated JSON API for active remote listings. The integration keeps only explicit Portugal, European or worldwide eligibility, validates the canonical Remotive job URL, links to the original listing and identifies Remotive as the source. Checks are spaced at least seven hours apart (at most four per rolling 24 hours); the source warns that listings are delayed by 24 hours and requires attribution. The feed is used only in this private JobFinder instance, not republished to third-party job sites.
- SmartRecruiters covers BoschGroup, Devoteam, NatixisInPortugal, AlterSolutions, Devexperts and Eurofins. It checks up to ten pages of 100 Portugal postings per employer.
- Greenhouse covers Cloudflare, Datadog, Feedzai, PagerDuty and Talkdesk. It looks for Portugal or recognised cities in the location and posting metadata. Roles listed only as EMEA can be missed.
- Public Ashby boards cover EverAI, Zego and Ashby. They use the official public posting API and preserve the original Ashby job URL.

Live HTTP smoke checks in December 2026 returned 200 for Talkdesk on Greenhouse, EverAI/Zego/Ashby on Ashby, Jobicy, and Devoteam on SmartRecruiters. Provider availability can still change; failed sources are reported separately and never roll back working sources.

## Safe Ubuntu backup and update procedure

JobFinder is not deployed or updated by this repository automatically. On a private Ubuntu host:

1. Stop only the affected API/worker units and preserve the repository status.
2. Run `npm run db:backup` and copy the private `data/cv/profile.json` and optional photo to a separate location.
3. Confirm the newest `backups/*/jobfinder.db` passes integrity and foreign-key checks.
4. Update only after the backup is verified: `git pull --ff-only`, `npm ci`, `npm run build`, `npm run db:migrate`.
5. Start the API and worker through the existing dedicated Node 24 runtime.
6. Verify `http://127.0.0.1:5173`, worker heartbeat, existing CV history and the profile file.
7. Roll back by restoring the verified database and previous Git revision while preserving private CV files.

Automatic backup assets are available in `deploy/`. They are templates and are not installed or enabled. Copy and replace `USER` paths explicitly, review permissions, and enable only after the owner approves a systemd user service/timer.
- [Jobicy](https://jobicy.com) supplies up to 100 recent remote jobs across employers using its Portugal filter. Successful checks are spaced at least an hour apart. A regional listing does not establish eligibility to work from Portugal. The original, validated Jobicy URL (including its slug) is retained for attribution and applications.
- [Himalayas](https://himalayas.app) uses the official public search, browse and job-status API. Successful refreshes are spaced at least 24 hours apart and bounded to four search pages, two browse pages and eight tracked-job status checks. Listings are remote and restricted to Portugal when the provider supplies location restrictions; only controlled facts, expiry dates and validated official application links are retained. Visible Himalayas attribution is shown in the app. An optional API key is private server-side configuration; discovery works without one. It uses additive migration `0012_himalayas_discovery` (`himalayas_checked` and `expires_at`); stop the app and run `npm run db:migrate` after updating.

Automatic discovery uses titles for role and technology matching. On each supported card, or in **Editar condições**, **Analisar descrição** fetches a single existing SmartRecruiters, Greenhouse, public Ashby or Jobicy posting from its public API. Only controlled terms and numeric experience ranges return to the browser. Confirm suggestions before saving. No Groq request is involved. Source descriptions, company names from the aggregator and raw responses are discarded. Unknown conditions require manual review. A failed board does not block the others. Open the source listing to confirm it is still active. On networks with HTTPS_PROXY, Node 24 may require NODE_USE_ENV_PROXY=1.

The worker maintains a persistent analysis queue for supported SmartRecruiters, Greenhouse, public Ashby and Jobicy opportunities. It backfills existing jobs and processes small batches independently of daily discovery, retrying temporary provider failures with bounded delays. The dashboard reports pending, completed, partial, failed and unavailable analyses. Each card with a supported source also has **Analisar descrição**, which requests that one vacancy through the same persistent queue. Only controlled technology, experience, work-condition and work-model codes are stored; source descriptions and responses are discarded. Manual corrections and application state are preserved. Keep the worker running until the backlog is clear.

## Returning to an application

[View a fictional vacancy with two saved CV versions](docs/images/history.png)

Use **Guardadas** to set opportunities aside. Every imported vacancy keeps its application link across searches, edits and restarts, including when a board stops returning it. The employer can still close the listing. **Abrir candidatura** opens the site and **Copiar link** copies the address. Both leave the application status unchanged.

After a successful PDF generation the exact file is archived under that vacancy. Open the CV history to retrieve a previous version without calling Groq or rendering the file again. **Com CV guardado** filters the current tab to jobs with archived PDFs. Only mark **Candidatei-me** after submitting the application yourself.

Each card also has a manual application panel. It combines derived checklist items (confirmed compatible conditions, approved CV for the vacancy, applied state) with two explicit manual ticks (listing reviewed and documents ready), shows the newest-first state history recorded on explicit state changes, and generates a deterministic Portuguese cover-letter draft. The draft cites only CV-visible public profile evidence, lists unevidenced vacancy skills as gaps instead of claiming them, omits contact details and original vacancy text, and can be copied or downloaded as `.txt`. It is never stored and the approved profile file is unchanged. Add any contact details yourself and review before sending; nothing is submitted automatically. Application tracking uses additive migration `0011_application_tracking` (`application_state_history` and `application_checklist`); stop the app and run `npm run db:migrate` after updating.

## Hosting

Use a persistent Linux host for the local SQLite file, private CV directory, browser and worker. Keep the API on loopback behind the identity-checking Tailscale Serve setup. Do not expose the development proxy. A static frontend on Vercel alone cannot provide these services. Vercel Functions [only offer temporary writable storage](https://vercel.com/docs/functions/runtimes#file-system-support).

## Reading a match

The backend weighs role and skills (30), seniority, final-year eligibility and professional experience (20), hours and travel (20), location and working model (15), and contract and pay (15). Coverage is the sum of weights assessed. A score uses only that coverage, requires a known role and at least 60 points of coverage, and is hidden on exclusions. A score is not a probability. Thresholds are 85 (recommended) and 65 (good), and a confirmed recommendation also requires at least 80 % coverage. Missing facts have two distinct effects. **Blocking gaps** - unknown role, unknown career stage, unknown mandatory experience or unknown hiring country for remote work - keep the match in "Requisitos por confirmar". **Informational gaps** - salary, work hours, schedule, contract or final-year preference not stated - appear as questions and lower coverage, but never remove an otherwise suitable junior role from "Melhores correspondências". Confirmed senior, leadership, mid-level, unpaid, 4+ mandatory years, shift, on-call, outside-preferred-model/district and finalist-refusing vacancies never enter the best matches. Excluded entries remain reachable in the evaluation filter. Matching is derived from stored details on every request, so algorithm changes need no database migration.

The approved CV profile contributes verified skill evidence: explicitly professional use receives full evidence, profile skills and direct tags receive strong evidence, and public project or experience evidence receives a lower project weight. An empty or disabled matching flag excludes that skill from matching; the legacy default remains aligned with CV inclusion. Project and homelab skills demonstrate practical evidence, never professional employment duration. Listings requiring at least four years of professional experience are excluded. Only required experience entries count as mandatory: preferred and optional entries never block a recommendation or become exclusions; unconfirmed entries are never treated as mandatory or exclusions but keep the match pending confirmation, and unanalysed years stay unconfirmed.

For SmartRecruiters and Greenhouse vacancies, **Avaliar com IA** is an explicit, optional opt-in from the vacancy editor. It sends only public vacancy text and approved professional evidence (skill tags, project tags, experience categories and education labels) to Groq. Local description analysis on the card never sends data to Groq. Names, email, phone, address, photographs and private projects are not sent. The result is informational and cannot replace the deterministic eligibility score or manual confirmation. Invalid or unavailable AI responses fall back to local analysis.

January and February are treated as an exam period when selected for the opportunity. Check the actual exam dates. A theoretical class overlap requires review. Travel after work that conflicts with practical classes needs negotiation. On-call and shifts are exclusions only when explicitly marked as regular mandatory on-call or mandatory rotating shifts. Inferred labels are editable and can be wrong.

### Optional Telegram notifications

Telegram notifications are optional, disabled by default and never required for core operation. To opt in, set `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and optionally `TELEGRAM_DAILY_TIME` (default `07:00`, Europe/Lisbon) in the worker process environment, or in the private `DATA_DIR/cv/.env.telegram` file (default `data/cv/.env.telegram`; mode 0600 on POSIX; Git ignores it). Run `npm run telegram:check` to validate the configuration and send one fixed test message. Restart the worker after changing the configuration.

The worker sends at most one fixed aggregate daily summary after the configured time. It contains only review counts and fixed labels, never vacancy titles, descriptions, contacts, profile fields or secrets. Failed deliveries retry at most three times per day, 15 minutes apart, and never stop the worker. Only timestamps and attempt counters are stored in SQLite (`telegram_state`, additive migration `0010_telegram_state`), never the token or chat id. Credentials are never exposed to the browser UI or logs. Stop the worker and run `npm run db:migrate` after updating to apply this additive migration.

## Backups

The database and its backups contain personal CVs, including any photos embedded in those PDFs. Keep them private. Run `npm run db:backup` to create a timestamped snapshot under the configured data directory in `backups/`. It uses SQLite online backup and checks integrity and foreign keys before naming the file `jobfinder.db`. Ignore incomplete snapshots. Keep a second private copy on a different device. Test recovery using a fresh DATA_DIR with only the restored database before starting the app. Profile files, photos and keys are separate; the optional Telegram configuration file is also private and separate. No scheduled backup is installed.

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
| `npm run jobs:diagnose` | Read-only, aggregated report from the local database (uses `DATA_DIR`; never prints private data). Supports `-- --json` |
| `npm run telegram:check` | Optional explicit Telegram configuration check and one fixed test message |

## Importing jobs

1. Request a free read-only key at https://www.itjobs.pt/api. It arrives by email.
2. Create a file named `.env` in this folder with one line: `ITJOBS_API_KEY=` followed by the key. Git ignores this file.
3. Run `npm run itjobs:check`. It reads no job data while imports are paused.
4. After the pause: `npm run db:migrate`, then `npm run jobs:import`.

The last log line of an import has the number of listings created, updated, unchanged and rejected. The tests never contact ITJobs.

## Configuration

Development needs none, apart from the key above. [.env.example](.env.example) explains every setting. Only the two ITJobs commands read `.env`; everything else comes from the process environment, except optional Telegram settings which may also live in private `data/cv/.env.telegram`.

## Rules worth knowing

- **Access:** every request must carry the one allowed Tailscale login. This cannot be turned off, and the API always listens on `127.0.0.1` only. See `apps/server/src/http/access-control.ts`.
- **Logs** come only from `createLogger`, which keeps identities and raw requests out at every level.
- **Only fixed values from listings are stored:** codes, bounded numbers and dates. Titles, companies and texts are read in memory and dropped, because they can name people.
- **Salaries** are stored as published, always with their currency and period. ITJobs amounts are per year.
- **Not stated is not a fact:** values that a source fills in by itself are stored as `unknown` or empty.
- **Database writes** go through `writeTransaction`, which must stay short and synchronous.
- **Migrations** run only through `npm run db:migrate` (or `npm run dev`, before anything starts). The API and the worker refuse to start on a different schema version, with exit code 78.

## Local CV generator

Open **O meu CV** to edit your structured candidate profile: personal details, professional headlines, summaries, skills, projects, experience, education, languages and an optional JPEG photo. Use the up/down/remove buttons to reorder or remove entries. Full GitHub and LinkedIn profile URLs are accepted and stored as handles. Every field is validated with clear messages; nothing is saved until you click **Guardar perfil de CV**. Only include truthful facts. The legacy `profile.json` shape is still read and migrated on save.

Under the configured data directory (default `data/`), keep `cv/profile.json` and optionally `cv/photo.jpg` private. `cv/profile.json` uses the strict version 2 schema in `packages/shared/src/candidate.ts`; `templates/profile.example.json` is a fictional example. The older strict schema in `packages/shared/src/profile.ts` remains supported and is converted without inventing facts.

On each vacancy, open **Preparar CV**, choose the mode, whether to include the photo, and click **Gerar pré-visualização**. Review the PDF rendered by Chromium and the explanation of selection, method and gaps. Missing job requirements are reported as gaps and never added. You can edit the content for that vacancy only; **Atualizar pré-visualização** re-renders it and **Aprovar e guardar PDF** archives the exact approved document in the vacancy history. Later profile changes never alter archived PDFs. Previous versions remain downloadable from the history without calling AI or rendering again.

The template, fonts (bundled Noto Serif and Liberation Sans), colours, margins, A4 page size and photo handling are fixed by the application. Chromium runs offline with scripts and network disabled. Text is real searchable text; email, phone, GitHub, LinkedIn, portfolio and project links are clickable. If content exceeds one page, the renderer deterministically shortens bullets, removes lower-priority entries and optional blocks in a documented order and records each adjustment; it never shrinks fonts indefinitely or hides overflow. If it still cannot fit, the request returns a clear error. Set `CHROMIUM_PATH` to an installed Chromium executable, or install the matching browser with `npx playwright-core install chromium`. The API generates one document at a time in memory and never submits it.

The structured CV uses migration `0005_quiet_shadow_king` to extend `cv_versions` with status, method, model, template version and structured content/explanation metadata while preserving existing rows and PDFs. Stop the app and run `npm run db:migrate` after updating.

### Optional Groq selection and assisted writing

Run `npm run groq:setup` in a private local terminal. Paste the key only at the hidden prompt. This creates a plaintext `data/cv/.env.groq` next to the profile, with mode 0600 on POSIX. It refuses to overwrite an existing file. Run `npm run groq:check` for one model request using synthetic codes. Keep it out of Git and restrict it to your user. The server also accepts `GROQ_API_KEY` in its environment. Never set a `VITE_` key. The key never reaches the browser, logs or error messages.

The backend selects the Groq model (`openai/gpt-oss-20b`, the recommended replacement for the retired `llama-3.1-8b-instant`). Three modes are available per vacancy:

- **Local** (default, no key): deterministic selection from the approved profile.
- **Groq selection**: sends only role/skill codes and project tag lists; the model can only reorder existing project IDs. No free text, contacts, photo, employer or IDs are sent. Invalid indices, duplicates, extra fields, timeouts, rate limits or invalid answers fall back to local selection.
- **Groq assisted writing**: explicitly opted-in per profile summary/project via `aiTextConsent`; sends only consented approved facts and wording, never ITJobs data. Strict Zod validation rejects HTML, URLs, extra fields, unknown IDs and invented numbers, technologies or proper names. Results are marked as a draft until you review and approve. Responses are cached privately in memory keyed by a profile hash and cleared whenever the profile is saved.

Groq requests are bounded by input/output limits, timeouts and at most two attempts on transient network, 429 or 5xx failures. Job scores, the worker and CLI CV generation stay local. ITJobs remains paused and its data is never sent to any AI provider.
