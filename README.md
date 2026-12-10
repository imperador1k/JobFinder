# JobFinder

A personal tool to find, filter and prepare job applications in Portugal. It never applies or writes to recruiters by itself.

**Current state: Phase 0, the foundation.** The API, the worker, the database and a status page exist. Job search does not exist yet.

- [Architecture and design](docs/superpowers/specs/2026-12-10-jobfinder-design.md)
- [Phase 0 plan](docs/superpowers/plans/2026-12-10-phase-0-foundation.md)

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

## Configuration

Development needs none. [.env.example](.env.example) explains every setting; they are read from the process environment.

## Rules worth knowing

- **Access:** every request must carry the one allowed Tailscale login. This cannot be turned off, and the API always listens on `127.0.0.1` only. See `apps/server/src/http/access-control.ts`.
- **Database writes** go through `writeTransaction`, which must stay short and synchronous.
- **Migrations** run only through `npm run db:migrate` (or `npm run dev`, before anything starts). The API and the worker refuse to start on a different schema version, with exit code 78.
