# Test report

Latest verification: 2026-12-27 (session 14, authorised local database backup, migration and read-only diagnostics; session 13 extended local browser E2E coverage). Environment: Windows, Node.js 24.24.0 from `%LOCALAPPDATA%\JobFinder\node-v24.24.0-win-x64`, TypeScript 7.0.2, Vitest 5.1.2, Vite 8.4.2, Playwright Chromium.

## Session 14 local database migration, diagnostics and M3-02 verification

- Verified no JobFinder API/worker processes were running.
- Created a verified pre-migration SQLite online backup under `data/backups/` (`journal_mode = delete`, `integrity_check = ok`, `foreign_key_check` empty), as `npm run db:backup` enforces `assertSchemaCurrent` prior to migration.
- `npm run db:migrate`: exited 0 (`Database is up to date.`).
- `npm run db:backup`: exited 0 (`Cópia SQLite verificada em backups/.../jobfinder.db no diretório de dados.`).
- `npm run jobs:diagnose`: exited 0 (read-only; `MATCH_VERSION` 3, 401 opportunities, 0 analysis failures).
- Implemented M3-02 (`packages/shared/src/links.ts`, `apps/server/src/modules/discovery/alerts.ts`, `apps/server/src/worker/worker.ts`):
  - Targeted tests (`alerts.test.ts`, `worker.test.ts`, `links.test.ts`): 3 files, 18 passed.
  - `npm run build`: passed (`141` modules transformed).
  - `npm test -- --reporter=dot`: passed (`53` files, `1866` passed, `3` skipped, `64.99 s` before `KI-01` fix; `39.17 s` after setting `maxWorkers: 4` in `vitest.config.ts` and `intervalMs: 200` in `sources/itjobs/client.test.ts`).
  - `npm run test:e2e`: passed (`141` modules built, all synthetic browser flows including `displayName` profile persistence and 375/390/768/1440 px viewports passed with no console/page errors).
- Production deployment (M9-04, 2026-12-27): verified pre- and post-migration SQLite backups, `npm run build` (`141` modules), `npm run db:migrate` (`Database is up to date.`), `jobfinder-api.service` and `jobfinder-worker.service` active on Node 24.24.0, and `npm run jobs:diagnose` (`MATCH_VERSION` 3, 414 opportunities: 279 analysed, 134 partial, 1 failed).

## Session 13 browser E2E coverage extension

- `npm run test:e2e` (includes `npm run build`): passed; TypeScript build and Vite production bundle (140 modules, `index-*.js` 416.92 kB, `postal-mime` chunk 85.65 kB). New browser assertions passed for evaluation/experience/role/text filters, availability date editor persistence in `profile.json` with unchanged match statuses/scores and preferences, manual Himalayas link plus synthetic `.eml` alert import preserving canonical `applicationLink`, duplicate import ignoring and the four viewports (375/390/768/1440 px) with no console/page errors.
- `npm test -- --reporter=dot`: passed; 52 files, 1862 passed, 3 skipped (~52.0 s).
- No application/source behavior changed (test script and documentation only); no live provider requests/credentials, production access, database migration or deployment. Committed as `18f15ef`, followed by a docs-only checkpoint.
- `git diff --check`: passed after the final documentation updates.

## Session 12 Himalayas adapter verification

- Focused provider/store/route/privacy/migration/application tests: 9 files, 136 passed.
- `npm run build`: passed; `tsc -b` and Vite production build (140 modules).
- `npm test -- --reporter=dot`: passed; 52 files, 1862 passed, 3 skipped (~43.6 s). An earlier session 12 run with `--maxWorkers=2` passed with the same counts.
- `npm run test:e2e`: passed on temporary synthetic data; manual details, application checklist/cover-letter/state history, skill gaps, preference history/restore, CV flows and 375/390/768/1440 px checks all completed without browser console/page errors.
- No live Himalayas requests/credentials, provider quotas, production access or database migration were used. The implementation and verification work was committed and pushed to `origin/main` as `894e2fe`, followed by a docs-only checkpoint.
- `git diff --check`: passed after the final documentation updates.

## Session 11 provider audit verification

- Official-source M2-01 audit completed on 2026-12-26 using read-only fetches of official provider documentation/terms (Adzuna, Himalayas, Remote OK, We Work Remotely, EURES, Lever, Recruitee, The Muse, Landing.Jobs, Workable, Teamtailor, Personio and others); no live provider API calls with credentials, job imports, Groq/Telegram quota or production access.
- No source or test files changed; build, Vitest and browser E2E were not rerun. Latest code results remain session 10 (below).
- `git diff --check`: clean after the documentation patch.

## Latest code result (session 10, 2026-12-23)

| Check | Command | Result |
|---|---|---|
| Type-check + production build | `npm run build` | Passed. 140 modules transformed. `index-*.js` 415.70 kB (124.81 kB gzip), CSS 8.98 kB (2.68 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip). |
| Full test suite | `npm test -- --reporter=dot` | Passed cleanly twice; 51 files, 1841 passed, 3 skipped (~42.5 s and ~47.7 s). Two intermediate parallel runs hit known KI-01 flakes: `sources/itjobs/client.test.ts` timing (`expected 99.409... to be greater than 100`, isolated 45 passed), then `logging.test.ts` timeout and `processes.test.ts` `ECONNREFUSED` (isolated 51 passed, 3 skipped); affected-file checks and full reruns passed cleanly. |
| Local browser E2E | `npm run test:e2e` | Passed. Manual details (incomplete -> recommended, persisted after reload), application state new -> saved -> applied -> ignored with tab counts/persistence, application checklist manual tick persistence, truthful cover-letter generation/download (`Carta-Cloudflare-202.txt`, evidenced skills, gaps, no contact details, profile bytes unchanged), state history `[ignored, applied, saved]`, aggregate learning-plan panel (Docker theme 2/2 100% before ignoring a vacancy and 1/2 50% after; separate unpaid exclusion count; hard-excluded Kubernetes never listed as learnable), preference history save 25 -> 35 -> restore 25 with dedup, history `[25, 35, 25]`, `Preferências restauradas.` notice and reload persistence, deterministic local CV preview/edit/update/approve (`CV-Cloudflare-202-v1.pdf`) and history re-download byte-identical; 375/390/768/1440 px document width matched viewport, manual/Preferences dialogs inside viewport, 5 checklist items with 1 manual tick checked, 1 learnable gap and 1 hard-exclusion item per viewport, no console/page errors. |
| Feedback browser validation (session 5) | Local Playwright + Chromium against temporary synthetic `DATA_DIR` at 375/390/768/1440 px | Passed. Document width matched viewport at every size, no console/page errors; positive/negative feedback notes rendered, excluded card had no feedback and stayed "Incompatível", blocked card kept its status tag, sidebar/report transparency present; saving a synthetic card updated counts and removed its feedback note while exclusions stayed excluded. |
| Whitespace check | `git diff --check` | Clean. |

## Acceptance coverage

`apps/server/src/modules/discovery/acceptance.test.ts` preserves 40 tests:

- 36 evaluation scenarios covering junior roles, 0-3 years progression, 4+ years exclusion, preferred/optional/unknown experience, senior/leadership exclusions, mid-level stretch, unknown seniority, missing salary/schedule/contract, internships, unpaid work, shifts/on-call, remote Portugal eligibility, districts, finalist refusal, evidence tiers, unknown role/model/district, role mismatch, coverage thresholds, technical relevance, schedule conflicts and incomplete title-only facts.
- 4 mixed-title extraction scenarios (Junior/Senior ambiguity, Engineer I/II lower level, Graduate, Associate).

Additional acceptance coverage added in session 2:

- `store.test.ts`: preference changes recalculate derived matches immediately without migration; profile evidence tiers change scores on next read; manual state/details survive preference changes and duplicate imports; rows stored before matching v3 recalculate on read; provider failure isolation with failed rate-limit timestamp retried later; repeated imports deduplicate, preserve manual work, keep longer user links, reopen closed listings and keep reposts separate.
- `synthetic-descriptions.test.ts` (5 tests): Greenhouse-shaped synthetic full description extracts controlled facts and reaches `good_match` without storing text/contact markers; SmartRecruiters-shaped 5-year mandatory requirement excludes; missing experience facts stay unknown and block confirmation; preferred-only years stay preferred and do not become mandatory; title facts combine with description hints.
- `search.test.ts` (+1 test): `matchGuidance()` distinguishes blocking gaps, mismatch note and ordinary informational questions.

Additional acceptance coverage added in session 3:

- `review.test.ts` (3 tests): aggregate review counts/queue totals exclude non-active items from active counts and count stale analyses globally; `isStaleAnalysis()` flags only completed statuses (`analysed`, `partial`, `manual_review`) from an older extractor version; `inbox()` exposes per-item stale flags, review summary and aggregate queue counts without leaking candidate secret markers.

Additional acceptance coverage added in session 4:

- `candidate.test.ts` (+1 test): accepts additive availability date ranges, does inclusive lookup with `availabilityForDate()`, preserves profiles without ranges unchanged, and rejects invalid dates, reversed ranges, overlaps, duplicate ids and unknown kinds; matching evidence is identical with or without ranges.
- `profile.test.ts` (+2 tests): an existing profile JSON file without ranges reads unchanged and gains ranges on save without losing fields; invalid/overlapping ranges return 400 without echoing private notes in responses or logs.
- `store.test.ts` (+1 test, 7 total): availability date ranges leave matches, scores, review summary and hard exclusions unchanged.

Additional acceptance coverage added in session 5:

- `feedback.test.ts` (3 tests): no signals without explicit decisions; saved/applied create positive similarity and ignored negative similarity without annotating decided, excluded, closed, incomplete or neutral items and without mutating input; ties stay neutral and applied outweighs ignored.
- `store.test.ts` (+1 test): saved/ignored decisions add feedback signals without changing any match object, blocked gaps keep questions and status, hard-excluded items stay excluded with null score and no feedback.
- `search.test.ts` (+1 test): `feedbackAdjustment()` is bounded to ±10; feedback cannot cross status tiers (recommended > good_match > promising > review_required), excluded is always -100 regardless of signal, `review_required` keeps blocking questions, and `not_recommended` stays fixed.

Additional acceptance coverage added in session 6:

- `scripts/e2e-local.mjs` (run with `npm run test:e2e`) adds repeatable browser coverage without touching Vitest acceptance fixtures: synthetic temporary SQLite + synthetic profile v2 + three synthetic Cloudflare opportunities, built web served by the local API, unique synthetic login/origin, port preflight (`E2E_PORT`, default 4311), optional `CHROMIUM_PATH`, and cleanup of API and temp directory.
- Covers manual details dialog persistence and status recomputation, application state tabs/persistence across reload, local CV draft/edit/update/approve/archive/history/download with byte-level PDF checks and privacy/profile-immutability assertions, plus 375/390/768/1440 px layout and console/page-error checks.

Additional acceptance coverage added in session 7:

- `store.test.ts` (+2 tests, now 10): explicit changed preference saves create snapshots and identical saves deduplicate; restoring an older snapshot reuses normal preference updates so role-mismatch stays `not_recommended`, unpaid stays excluded, unknown-model blocking gap stays `review_required` with questions, and unknown restore ids return null; retention keeps newest 50 snapshots, zero limit returns empty and corrupt/unknown JSON rows are skipped/rejected without throwing.
- `discovery.test.ts` (+1 test): `GET /preferences/history` requires authentication (401), restore POST rejects missing origin (403), PUT deduplicates identical preferences and orders history newest-first, restoring an older version returns `{ ok: true, preferences }` and appends a new snapshot, strict payloads with extra/non-integer/zero/secret values return 400 without echoing secrets in bodies/logs, and unknown id returns fixed 404.
- `privacy.test.ts`: migrated schema table list includes `preference_history` and its columns are exactly `id`, `saved_at`, `preferences`.
- `scripts/e2e-local.mjs`: preference history flow saves two versions, verifies dedup/current marker, restores the older version, checks API state/history/order and reload persistence, asserts profile file bytes unchanged, and verifies the Preferences dialog fits/scolls without overflow at 375/390/768/1440 px.

Additional acceptance coverage added in session 8:

- `telegram.test.ts` (11 tests): disabled by default and explicit validated opt-in with env/file precedence; invalid enabled flag/token/chat id/time rejected without echoing values; aggregate-only fixed daily message; fixed Telegram endpoint, timeout, redirect rejection, strict response validation and contained failures; one send per Lisbon day after scheduled time with timestamps-only state and no vacancy/source data, including a daily-time-change guard; bounded three attempts per day spaced 15 minutes and next-day reset; concurrent sends claim only once; CLI check disabled/invalid/sent/failed without secrets.
- `worker.test.ts` (+3 tests): disabled Telegram makes no fetch call; enabled Telegram sends the mocked fixed aggregate summary, keeps the worker alive and logs no token/chat id; invalid config logs a fixed warning and makes no fetch call.
- `privacy.test.ts`: migrated table list includes `telegram_state` with exact columns `id`, `last_sent_at`, `last_attempt_at`, `attempts`; migration 0010 is additive.
- Targeted run for the three affected files passed (45 tests).

Additional acceptance coverage added in session 9:

- `application.test.ts` (2 tests): checklist `conditions` is done only for confirmed compatible `recommended`/`good_match` evaluations; `stretch`, `not_recommended`, `review_required` and `incomplete` stay unchecked/unblocked; exclusions and closed vacancies are blocked; `cv`, `applied` and explicit manual ticks derive correctly without inventing progress.
- `cover-letter.test.ts` (4 tests): deterministic Portuguese draft cites only evidenced skills and public CV entries with accurate category wording, lists gaps, and omits private/non-CV entries and contact details; unknown role returns null; no-evidence profile stays generic; private or non-CV profile entries never count as evidence; education wording respects profile status.
- `store.test.ts` (+2 tests, now 12): checklist derives conditions/CV/applied state, blocks excluded/closed items, persists idempotent manual ticks and clearing/unknown references without changing matches; state history exposes controlled states newest-first and does not alter the stored state or match.
- `discovery.test.ts` (+2 tests): checklist PATCH requires auth/origin (401/403), rejects extra data/secret echo with 400 without echoing input, returns 404 for unknown vacancy, persists ticks and clearing without changing matches; PATCH item records history only on state change. Cover-letter POST requires auth/origin (401/403), rejects extra data/unknown vacancy with 400/404, returns fixed 422 messages for missing/malformed profile and unknown role without leaking profile content, returns grounded draft with `no-store`, omits contact details/private data, leaves profile bytes unchanged and stores no profile content in application tables.
- `privacy.test.ts`: migrated table list includes `application_checklist` and `application_state_history` with exact controlled columns; no candidate or description content in those tables.
- `scripts/e2e-local.mjs`: application checklist tick persistence across reload, cover-letter generation/edit/download checks (subject/body/evidence/gaps/profile immutability), state history `[ignored, applied, saved]` after transitions, and checklist layout metrics at 375/390/768/1440 px.

Additional acceptance coverage added in session 10:

- `gaps.test.ts` (3 tests): aggregates only learnable gaps from open, non-ignored preferred known-role opportunities without confirmed exclusions; hard exclusions are reported separately by category and never contribute learnable gaps; profile and public project evidence determine gaps, legacy/profile-unavailable flow invents no learnable gaps, and output is bounded to 20 deterministically ordered by count then skill code.
- `store.test.ts` (+1 test, now 13): `inbox()` derives skill gaps on read from relevant opportunities, changes when a vacancy is ignored without altering any match object, reports unpaid hard exclusions separately and never stores profile data; without an approved profile, no learnable gaps are returned.
- `discovery.test.ts` (+1 test): `GET /api/v1/discovery` skill gaps summary is aggregate-only, `no-store`, starts empty without an approved profile, is grounded in matching profile evidence once the profile exists, and exposes no profile email/location in response, logs or database.
- `scripts/e2e-local.mjs`: seeds an additional synthetic unpaid excluded vacancy and controlled skills, asserts learning-plan counts/themes/exclusion separation before and after ignoring a vacancy, profile immutability remains intact, and checks one gap item plus one hard-exclusion item at 375/390/768/1440 px with no console/page errors.

## Baseline note

An earlier baseline run before v3 changes had 2 flaky failures under parallel load (`logging.test.ts` timeout and `processes.test.ts` ECONNREFUSED). Both passed in isolation (51 passed, 3 skipped). The latest full run passed cleanly. See `KNOWN_ISSUES.md` KI-01.

## Not run

- Production diagnosis or migration (no production access).
- Live provider network checks (keep tests offline and deterministic).
- Browser flows outside the covered dashboard/feedback/availability/manual/application preparation/state/learning-plan/preference-history/CV set (for example full filters, alert import and every settings view).
- Live Telegram network checks (tests use synthetic credentials and mocked `fetch` only).

## Transient runs in session 10

One intermediate parallel full-suite run failed in `apps/server/src/modules/sources/itjobs/client.test.ts` on its 100 ms spacing assertion (`expected 99.4092999999998 to be greater than 100`, known KI-01 timing flake under load). The file passed in isolation (45 tests) and the next full run passed cleanly (51 files, 1841 passed, 3 skipped, ~42.5 s). A later intermediate full run (after the final UI wording clarification) hit known parallel flakes in `logging.test.ts` (5000 ms timeout) and `processes.test.ts` (`ECONNREFUSED`); both passed in isolation together (51 passed, 3 skipped) and the final full run passed cleanly (51 files, 1841 passed, 3 skipped, ~47.7 s). No tests were removed, skipped or weakened; see `KNOWN_ISSUES.md` KI-01.

## Transient runs in session 9

One intermediate parallel full-suite run hit known KI-01 flakes: `processes.test.ts` failed with `ECONNREFUSED` (twice across retries) and `render.test.ts` timed out at 90 s under load. Both affected files passed in isolation (`processes.test.ts`: 12 passed, 3 skipped; `render.test.ts`: 5 passed) and the full reruns passed cleanly (50 files, 1836 passed, 3 skipped, ~43.1 s and ~45.4 s). No tests were removed, skipped or weakened.

## Transient runs in session 8

None. The targeted suite, full suite, build and synthetic browser E2E passed cleanly.

## Transient runs in session 7

One intermediate parallel full-suite run failed in `apps/server/src/modules/sources/itjobs/client.test.ts` on the abort/request-count assertion (known timing flake under load). The file passed in isolation (45 tests) and the next full run passed cleanly (47 files, 1812 passed, 3 skipped). No tests were removed, skipped or weakened; see `KNOWN_ISSUES.md` KI-01.

## Transient runs in session 5

Two intermediate parallel full-suite runs hit known timing/process flakes: `logging.test.ts` timed out at 5000 ms and `processes.test.ts` hit `ECONNREFUSED`; another hit the 100 ms spacing assertion in `apps/server/src/modules/sources/itjobs/client.test.ts` (98.096 ms). Each affected file passed in isolation (`logging` + `processes`: 51 passed, 3 skipped; `itjobs/client`: 45 passed) and the final full suite run passed cleanly. No tests were skipped, removed or weakened; see `KNOWN_ISSUES.md` KI-01.
