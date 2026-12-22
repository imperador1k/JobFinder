# Test report

Latest verification: 2026-12-22 (session 6). Environment: Windows, Node.js 24.24.0 from `%LOCALAPPDATA%\JobFinder\node-v24.24.0-win-x64`, TypeScript 7.0.2, Vitest 5.1.2, Vite 8.4.2, Playwright Chromium.

## Latest result

| Check | Command | Result |
|---|---|---|
| Type-check + production build | `npm run build` | Passed. 139 modules transformed. `index-*.js` 405.00 kB (122.02 kB gzip), CSS 7.49 kB (2.41 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip). |
| Full test suite | `npm test -- --reporter=dot` | Passed cleanly. 47 files, 1809 passed, 3 skipped. Duration ~47.0 s. |
| Local browser E2E | `npm run test:e2e` | Passed. Built bundle served by local API on 127.0.0.1:4311 with temporary synthetic `DATA_DIR`. Manual details (incomplete -> recommended, persisted after reload), application state new -> saved -> applied -> ignored with tab counts/persistence, deterministic local CV preview/edit/update/approve (`CV-Cloudflare-202-v1.pdf`) and history re-download byte-identical; profile bytes unchanged and per-vacancy edit absent from API storage; 375/390/768/1440 px document width matched viewport, dialog inside viewport, no console/page errors. |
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

## Baseline note

An earlier baseline run before v3 changes had 2 flaky failures under parallel load (`logging.test.ts` timeout and `processes.test.ts` ECONNREFUSED). Both passed in isolation (51 passed, 3 skipped). The latest full run passed cleanly. See `KNOWN_ISSUES.md` KI-01.

## Not run

- Production diagnosis or migration (no production access).
- Live provider network checks (keep tests offline and deterministic).
- Browser flows outside the covered dashboard/feedback/availability/manual/application/CV set (for example full filters, alert import and every settings view).

## Transient runs in session 5

Two intermediate parallel full-suite runs hit known timing/process flakes: `logging.test.ts` timed out at 5000 ms and `processes.test.ts` hit `ECONNREFUSED`; another hit the 100 ms spacing assertion in `apps/server/src/modules/sources/itjobs/client.test.ts` (98.096 ms). Each affected file passed in isolation (`logging` + `processes`: 51 passed, 3 skipped; `itjobs/client`: 45 passed) and the final full suite run passed cleanly. No tests were skipped, removed or weakened; see `KNOWN_ISSUES.md` KI-01.
