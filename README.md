# JobFinder

JobFinder is a local-first project for finding jobs in Portugal. The goal is to shortlist relevant roles and explain each match. The applicant reviews each listing and submits applications manually.

**This version covers ingestion.** It includes a Fastify API, a separate worker, SQLite storage and a React status page. Ranking and a job browser are still planned.

**Live ITJobs imports are paused** pending clarification about data processing and storage. The [permission check](apps/server/src/modules/sources/itjobs/permission.ts) blocks `npm run jobs:import`. The tests use synthetic listings.

## What happens to a listing?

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
