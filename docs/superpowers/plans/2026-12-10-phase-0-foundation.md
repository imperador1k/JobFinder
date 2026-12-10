# JobFinder Phase 0 (Foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Implemented and independently reviewed on 2026-12-10. The review added a shutdown time limit (`http/close-app.ts`) and atomic migrations. Final verification found and fixed one more problem: two processes opening a brand-new database at once could fail with `database is locked` (`enableWal` in `database/client.ts`).

**Issues left for Phase 1:** The review also found three minor problems. All three were fixed at the start of [Phase 1](2026-12-10-phase-1-job-ingestion.md), which describes the final solutions. At `info`, request lines still include `Host` and the full URL, so keep sensitive data out of query strings. The table shows them as they were in Phase 0.

| Issue | Where | Suggested fix |
|---|---|---|
| A worker heartbeat dated in the future counts as `running`, for example after the server clock is corrected backwards. | `workerState` in `apps/server/src/http/health.route.ts` | Treat a heartbeat more than 90 seconds ahead as `stale`, with a test. |
| Some header values can reach the logs. With `LOG_LEVEL=trace`, a malformed request logs its raw bytes, including the Tailscale login. At `info`, request lines include `Host` and the full URL. The comment saying header values are never logged is too broad. Until fixed, do not use `trace` in production. | Fastify logging in `apps/server/src/http/app.ts`; comment in `access-control.ts` | Remove `rawPacket` from logged errors and narrow the comment. Keep sensitive data out of query strings. |
| The test "the worker runs without the API" proves little: it waits for a log line written before the worker loop starts. | `apps/server/src/processes.test.ts` | Wait for a heartbeat in the database instead. |

**Goal:** A tested skeleton in which a Fastify API and a separate worker share one SQLite database, with a web page showing their health.

**Architecture:** An npm workspace with `packages/shared` (Zod schemas), `apps/server` (one package, entry points for API, worker and migrations) and `apps/web` (React + Vite). TypeScript is always compiled with `tsc -b`, and the same JavaScript runs in development and production.

**Tech Stack:** Node 24, TypeScript 7, Fastify 5, Zod 4, Drizzle ORM, better-sqlite3, Pino, React 19, Vite 8, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-10-jobfinder-design.md`

## Global Constraints

- Node `>=24.0.0 <25`, enforced by `engine-strict`, with `24.24.0` in `.node-version`; npm workspaces; ES modules everywhere.
- Exact dependency versions from section 11 of the spec, saved without `^`. Add nothing else.
- Code must run on Windows 11 (development) and Ubuntu 26.04 x86_64 (server).
- The API listens only on `127.0.0.1` (constant, not configurable). Port defaults to 4310.
- Every request needs the configured `Tailscale-User-Login`. There is no way to disable this.
- Only `migrate.main.ts` migrates. Writes go through `writeTransaction`.
- Only the API and worker skeleton: no job tables, sources, queue, scheduling, AI, PDF or systemd units.
- **No commits, push, merge or deploy.** Each task ends with a checkpoint instead.
- Never log environment values. No secrets in any file.
- Interface text in European Portuguese; code and documentation in English.

## Review Focus

1. `DATA_DIR` does not exist, or contains spaces and accents: it is created and works (Task 2).
2. Processes started before migrating: exit code 78 and a message naming `npm run db:migrate` (Tasks 2 and 4).
3. Port already in use: exit code 1 and a message naming the port, no stack trace (Task 4).
4. Unknown `/api/...` address: JSON 404, never the web page (Task 3).
5. Worker killed without warning: health shows `stale`, not `running` forever (Tasks 3 and 4).

## File Structure

| File | Responsibility |
|---|---|
| `package.json`, `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts` | Workspace, build and test setup |
| `.gitignore`, `.gitattributes`, `.env.example`, `README.md` | Repository hygiene and instructions |
| `packages/shared/src/health.ts`, `index.ts` | Health response contract |
| `apps/server/src/config/config.ts` | Read and validate the environment |
| `apps/server/src/database/schema.ts`, `client.ts`, `migrations.ts` | Tables, connection, migration and version check |
| `apps/server/src/database/heartbeats.ts` | Read and write process heartbeats |
| `apps/server/src/http/app.ts`, `health.route.ts` | Fastify application and health endpoint |
| `apps/server/src/worker/worker.ts` | Worker loop |
| `apps/server/src/startup.ts` | Shared startup errors and shutdown signals |
| `apps/server/src/{api,worker,migrate}.main.ts` | Thin entry points |
| `apps/web/src/` | Status page |
| `scripts/dev.mjs` | Start everything for development |

---

### Task 1: Workspace, shared contract and configuration

**Files:**
- Create: root files listed above except `README.md`; `packages/shared/{package.json,tsconfig.json,src/health.ts,src/index.ts}`; `apps/server/{package.json,tsconfig.json,src/config/config.ts}`
- Test: `packages/shared/src/health.test.ts`, `apps/server/src/config/config.test.ts`

**Interfaces:**
- Produces:
  - `healthResponseSchema` and `type HealthResponse` from `@jobfinder/shared`:
    `{ status: 'ok' | 'degraded' | 'error'; version: string; database: { ok: boolean }; worker: { state: 'running' | 'stale' | 'never_seen'; lastBeatAt: string | null } }`, where `lastBeatAt` is an ISO date-time
  - `loadConfig(env: NodeJS.ProcessEnv): Config`, with `Config = { nodeEnv: 'development' | 'test' | 'production'; port: number; allowedLogin: string; publicOrigin: string; dataDir: string; databasePath: string; logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' }`
  - `class ConfigError extends Error`

- [ ] **Step 1: Create the workspace**

Run `git init -b main` (no commit). Root `package.json`: private, `"type": "module"`, workspaces `packages/*` and `apps/*`, the `engines` range above, and these scripts:

| Script | Command |
|---|---|
| `build` | `tsc -b && npm run build -w @jobfinder/web --if-present` |
| `test` | `tsc -b && vitest run` |
| `check` | `npm run build && vitest run` |

`tsconfig.base.json`: `target` es2023, `module` nodenext, `strict`, `noUncheckedIndexedAccess`, `composite`, `rewriteRelativeImportExtensions`, `skipLibCheck`. Each package sets `rootDir: src` and `outDir: dist`; server references shared. `@jobfinder/shared` exports `./dist/index.js` with its types. Vitest includes only `**/src/**/*.test.{ts,tsx}`.

`.gitignore`: `node_modules/`, `dist/`, `data/`, `*.tsbuildinfo`, `.env`, `.env.*`, `!.env.example`, `*.db*`, `*.eml`. `.gitattributes`: `* text=auto eol=lf`, because the code is also deployed to Linux.

- [ ] **Step 2: Write the failing tests**

```ts
// health.test.ts
const valid = { status: 'degraded', version: '0.0.0', database: { ok: true }, worker: { state: 'never_seen', lastBeatAt: null } };
test('accepts a valid response', () => expect(healthResponseSchema.parse(valid)).toEqual(valid));
test('rejects an unknown worker state', () =>
  expect(healthResponseSchema.safeParse({ ...valid, worker: { state: 'fine', lastBeatAt: null } }).success).toBe(false));

// config.test.ts
test('uses safe defaults', () =>
  expect(loadConfig({})).toMatchObject({ nodeEnv: 'development', port: 4310, allowedLogin: 'developer@localhost', publicOrigin: 'http://127.0.0.1:5173', logLevel: 'info' }));
test('resolves paths', () => {
  const c = loadConfig({ DATA_DIR: 'x' });
  expect(c.dataDir).toBe(resolve('x'));
  expect(c.databasePath).toBe(join(resolve('x'), 'jobfinder.db'));
});
test.each(['0', '70000', 'abc'])('rejects port %s', (PORT) => expect(() => loadConfig({ PORT })).toThrow(/PORT/));
test.each(['DATA_DIR', 'ALLOWED_TAILSCALE_LOGIN', 'PUBLIC_ORIGIN'])('production requires %s', (name) =>
  expect(() => loadConfig({ ...production, [name]: undefined })).toThrow(name));
test('production refuses the development identity', () =>
  expect(() => loadConfig({ ...production, ALLOWED_TAILSCALE_LOGIN: 'developer@localhost' })).toThrow(/ALLOWED_TAILSCALE_LOGIN/));
test('production requires an HTTPS origin', () =>
  expect(() => loadConfig({ ...production, PUBLIC_ORIGIN: 'http://x.ts.net' })).toThrow(/PUBLIC_ORIGIN/));
test('errors never include the value', () => {
  expect(() => loadConfig({ PORT: 'hunter2' })).toThrow(ConfigError);
  expect(() => loadConfig({ PORT: 'hunter2' })).not.toThrow(/hunter2/);
});
```

- [ ] **Step 3: Run `npm install` and `npm test`.** Expected: FAIL, modules not found.

- [ ] **Step 4: Implement the schema and `loadConfig`**

The login is trimmed and lower-cased. Outside production `DATA_DIR` defaults to `data` at the repository root, located from `import.meta.url` so that the working directory does not matter. `.env.example` lists `NODE_ENV`, `PORT`, `DATA_DIR`, `ALLOWED_TAILSCALE_LOGIN`, `PUBLIC_ORIGIN` and `LOG_LEVEL` with their defaults and nothing else.

- [ ] **Step 5: Checkpoint.** `npm run check` passes. `git status --short` lists no `node_modules`, `dist` or `data`.

---

### Task 2: SQLite, migrations and heartbeats

**Files:**
- Create: `apps/server/drizzle.config.ts`, `apps/server/drizzle/` (generated), `apps/server/src/database/{schema,client,migrations,heartbeats}.ts`, `apps/server/src/startup.ts`, `apps/server/src/migrate.main.ts`
- Test: `apps/server/src/database/database.test.ts`

**Interfaces:**
- Consumes: `loadConfig`, `ConfigError`
- Produces:
  - `openDatabase(path: string): Database`, with `Database = { orm: BetterSQLite3Database<typeof schema>; sqlite: BetterSqlite3.Database; close(): void }`
  - `writeTransaction<T>(db: Database, work: () => T): T`, a synchronous `BEGIN IMMEDIATE` transaction that rolls back on error and rejects asynchronous work
  - `runMigrations(db: Database): void`
  - `assertSchemaCurrent(db: Database): void`, throwing `SchemaVersionError` with `reason: 'outdated' | 'newer'`
  - `recordHeartbeat(db: Database, name: 'worker', now: Date): void`
  - `readHeartbeat(db: Database, name: 'worker'): Date | null`
  - `exitCodeFor(error: unknown): 1 | 78` and `describeStartupError(error: unknown): string` from `startup.ts`

- [ ] **Step 1: Write the failing tests**

Each test uses a new temporary directory and closes its connections before removing it, since Windows locks open files.

```ts
test('creates a missing directory with spaces and accents', () => {
  const path = join(tmp, 'dados pessoais é', 'jobfinder.db');
  openDatabase(path).close();
  expect(existsSync(path)).toBe(true);
});
test('sets connection pragmas', () => {
  expect(db.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
  expect(db.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
  expect(db.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
});
test('detects a database that was not migrated', () => expect(() => assertSchemaCurrent(db)).toThrow(SchemaVersionError));
test('migrating twice is harmless', () => {
  runMigrations(db); recordHeartbeat(db, 'worker', t0); runMigrations(db);
  expect(() => assertSchemaCurrent(db)).not.toThrow();
  expect(readHeartbeat(db, 'worker')).toEqual(t0);
});
test('a second connection sees the latest heartbeat', () => {
  runMigrations(db);
  expect(readHeartbeat(other, 'worker')).toBeNull();
  recordHeartbeat(db, 'worker', t0); recordHeartbeat(db, 'worker', t1);
  expect(readHeartbeat(other, 'worker')).toEqual(t1);
});
test('startup errors are actionable', () => {
  expect(exitCodeFor(new SchemaVersionError('outdated'))).toBe(78);
  expect(exitCodeFor(new ConfigError('PORT'))).toBe(78);
  expect(exitCodeFor(new Error('x'))).toBe(1);
  expect(describeStartupError(new SchemaVersionError('outdated'))).toContain('npm run db:migrate');
});
```

Also test that `writeTransaction` rolls back on error, rejects an async callback, and holds the write lock from its start (a second connection with no timeout gets `SQLITE_BUSY`); and that a database migrated by a newer version is refused with reason `newer`.

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

- Table `process_heartbeats`: `name` text primary key, `beat_at` integer not null (UTC milliseconds). It is the only table in this phase.
- `openDatabase` creates the directory with mode `0o700`.
- `assertSchemaCurrent` compares the newest entry in `drizzle/meta/_journal.json` with the newest row in `__drizzle_migrations`. A missing table counts as outdated.
- The migrations folder is located from `import.meta.url`, so compiled code finds it from any working directory.
- `migrate.main.ts` migrates and closes. The API and worker only check; they never migrate.
- Root scripts: `db:generate` (`drizzle-kit generate` in the server package) and `db:migrate` (`tsc -b`, then `node apps/server/dist/migrate.main.js`).

- [ ] **Step 4: Run `npm run db:generate`, then `npm test`.** Expected: one SQL file creating `process_heartbeats`; PASS.

- [ ] **Step 5: Checkpoint.** `npm run db:migrate` twice: both exit 0 and `data/jobfinder.db` exists. `npm run check` passes.

---

### Task 3: API with authentication boundary and health endpoint

**Files:**
- Create: `apps/server/src/http/{app,access-control,health.route}.ts`
- Test: `apps/server/src/http/{app,access-control}.test.ts`

**Interfaces:**
- Consumes: `Database`, `readHeartbeat`, `healthResponseSchema`
- Produces: `buildApp(deps: { db: Database; version: string; allowedLogin: string; publicOrigin: string; now?: () => Date; webRoot?: string; logger?: FastifyBaseLogger }): Promise<FastifyInstance>`, and `WORKER_STALE_AFTER_MS = 90_000`

- [ ] **Step 1: Write the failing tests** using `app.inject` and a fixed `now`

| Test | Expected |
|---|---|
| no heartbeat | 200, `degraded`, worker `never_seen`, `lastBeatAt` null |
| heartbeat 90 s old | 200, `ok`, worker `running` |
| heartbeat 90.001 s old | 200, `degraded`, worker `stale` |
| database connection closed | 503, `error`, `database.ok` false, worker `never_seen` |
| `GET /api/v1/nope`, with `webRoot` set | 404, JSON `{ error: { code: 'not_found', message } }` |
| `GET /vagas`, with `webRoot` set | 200, content of `index.html` |
| a test route that throws `new Error('secret detail')` | 500, code `internal_error`, body does not contain `secret detail` |
| a test route with a Zod query schema, given bad input | 400, code `invalid_request` |
| request with `Origin: https://evil.example` | no `access-control-allow-origin` header |

Every health body must also pass `healthResponseSchema.parse`.

Access control, checked before anything else. Except where stated, each row applies to `/api/v1/health`, `/`, an asset and an unknown address:

| Request | Expected |
|---|---|
| no identity header, or an empty one | 401 `unauthenticated` |
| another login | 403 `forbidden` |
| allowed login in different letter case | accepted |
| two identity headers, one of them allowed | 403 |
| only `Tailscale-User-Name` or `X-Forwarded-User` | 401 |
| allowed login plus `Tailscale-Funnel-Request` | 403 |
| allowed login, `Host: evil.example` | 403 |
| allowed login, `POST` with a missing or foreign `Origin` | 403 |
| allowed login, `POST` with `Origin` equal to `publicOrigin` | accepted |
| rejected login | appears in neither the response nor the logs |

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, `app.ts` not found.

- [ ] **Step 3: Implement `buildApp`**

Use Zod directly as the validator. This replaces a dependency, so the exact form matters:

```ts
app.setValidatorCompiler<z.ZodType>(({ schema }) => (data) => {
  const result = schema.safeParse(data);
  return result.success ? { value: result.data } : { error: result.error };
});
```

Health stays 200 while the worker is down because the API itself is available. Set `bodyLimit` to 1 MiB. Serve `webRoot` with `@fastify/static`; only `GET` requests outside `/api/` fall back to `index.html`.

Access control is one `onRequest` hook registered first on the root instance. Allowed `Host` names are `127.0.0.1`, `localhost` and the host in `publicOrigin`; the port is ignored.

- [ ] **Step 4: Checkpoint.** `npm run check` passes.

---

### Task 4: Worker, entry points and process isolation

**Files:**
- Create: `apps/server/src/worker/worker.ts`, `apps/server/src/api.main.ts`, `apps/server/src/worker.main.ts`
- Modify: `apps/server/src/startup.ts`
- Test: `apps/server/src/worker/worker.test.ts`, `apps/server/src/processes.test.ts`

**Interfaces:**
- Consumes: everything above
- Produces: `runWorker(deps: { db: Database; logger: pino.Logger; signal: AbortSignal; intervalMs?: number; now?: () => Date }): Promise<void>` (interval 30 000 ms by default), and `shutdownSignal(): AbortSignal`, aborted by `SIGTERM` or `SIGINT`

- [ ] **Step 1: Write the failing worker tests**

| Test | Expected |
|---|---|
| start | heartbeat written immediately, before the first interval |
| after two intervals of 10 ms | heartbeat has advanced |
| abort during a 30 s wait | promise resolves in under 1 s |
| signal already aborted | resolves without writing a heartbeat |
| one heartbeat write throws | error logged, next interval writes again |

- [ ] **Step 2: Write the failing process tests**

These start the compiled entry points with `process.execPath`, a temporary `DATA_DIR` and a free port, and always stop their own children.

| Test | Expected |
|---|---|
| API and worker running, then the worker is killed | health becomes `ok`; after the kill, health still returns 200 and `database.ok` is true |
| API or worker started on a database that was not migrated | exit code 78, output contains `npm run db:migrate` |
| API started on an occupied port | exit code 1, output contains the port and no `    at ` stack lines |
| API started with `PORT=abc` | exit code 78, output contains `PORT` and not `abc` |
| API contacted through a non-loopback address of the same machine | connection refused |
| `SIGTERM` to each process (skipped on Windows, which cannot deliver it) | exit code 0 within 5 s |

The `stale` transition is covered in Task 3 with a fixed clock, so these tests do not wait 90 seconds.

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

Use `setTimeout` from `node:timers/promises` with the abort signal for the wait. Entry points only connect parts: load config, open the database, `assertSchemaCurrent`, run, and close on shutdown (`app.close()` before `db.close()`). The API sets `webRoot` to `apps/web/dist` when that folder exists. Logs are Pino JSON on stdout. Startup failures log one line from `describeStartupError`, then exit with `exitCodeFor`. Extend `describeStartupError` to cover `EADDRINUSE`.

- [ ] **Step 5: Checkpoint.** `npm run check` passes. Then run both processes by hand in a terminal and press Ctrl+C: each logs its shutdown and exits. Run the full suite on Linux in the local WSL Ubuntu, which covers the `SIGTERM` test skipped on Windows.

---

### Task 5: Status page, development script and README

**Files:**
- Create: `apps/web/{package.json,tsconfig.json,vite.config.ts,index.html}`, `apps/web/src/{main.tsx,App.tsx,health.ts,styles.css}`, `scripts/dev.mjs`, `README.md`
- Modify: root `package.json`, `tsconfig.json`
- Test: `apps/web/src/health.test.ts`

**Interfaces:**
- Consumes: `healthResponseSchema`, `GET /api/v1/health`
- Produces: `fetchHealth(fetchFn?: typeof fetch): Promise<HealthView>`, with `HealthView = { kind: 'loaded'; health: HealthResponse } | { kind: 'unauthorised' } | { kind: 'unreachable' }`

- [ ] **Step 1: Write the failing tests** with a fake `fetchFn`

| Response | Expected |
|---|---|
| 200 with a valid body | `loaded` |
| 503 with a valid body | `loaded`, status `error` |
| 401 or 403 | `unauthorised` |
| 502 with HTML | `unreachable` |
| 200 with a body that fails the schema | `unreachable` |
| rejected promise | `unreachable` |

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, `health.ts` not found.

- [ ] **Step 3: Implement the page**

One plain page, refreshed every 30 seconds, with `lang="pt-PT"`:

```text
JobFinder
Servidor          Disponível | Indisponível
Base de dados     Disponível | Com erro
Processamento     Em execução | Sem resposta desde 10/12/2026, 07:02 | Ainda não iniciado
```

Dates use `Europe/Lisbon`. State is always written as text, not shown by colour alone. Vite listens on `127.0.0.1:5173` and proxies `/api` to `http://127.0.0.1:4310`, adding `Tailscale-User-Login: developer@localhost`. An `unauthorised` view covers 401 and 403. The web `tsconfig.json` uses `module: esnext`, `moduleResolution: bundler`, `jsx: react-jsx` and the DOM library.

- [ ] **Step 4: Add `npm run dev`**

`scripts/dev.mjs` builds, migrates, then starts `tsc -b --watch`, the API and worker with `node --watch`, and Vite. Ctrl+C stops all of them. No new dependency.

- [ ] **Step 5: Write `README.md`**

Purpose, requirements, setup (`npm ci`, `npm run db:migrate`, `npm run dev`), the script list, the environment variables, the process diagram from the spec, and a link to the spec. State plainly that job search does not exist yet.

- [ ] **Step 6: Checkpoint**

`npm run check` passes. With `npm run dev`, open the page and confirm three situations: everything running; worker stopped for over 90 seconds; API stopped.

---

### Task 6: Acceptance

- [ ] **Step 1:** Copy the tree without ignored files to a temporary folder; run `npm ci` and `npm run check` there. Both pass.
- [ ] **Step 2:** `npm audit --omit=dev` reports 0 vulnerabilities.
- [ ] **Step 3:** In a temporary folder, on Windows and WSL Ubuntu with Node 24, load `better-sqlite3` and render one PDF with Playwright. Playwright is not added to the project.
- [ ] **Step 4:** One independent, read-only review by a separate agent covering architecture, security, database handling, process lifecycle, error handling and test coverage. Fix confirmed important findings test-first.
- [ ] **Step 5:** Go through the 12 acceptance criteria in section 14 of the spec and record the evidence for each, including anything not verified on Linux.
- [ ] **Step 6:** Report changed files, decisions and limitations. Stop: do not commit and do not start Phase 1.
