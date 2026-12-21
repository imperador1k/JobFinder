# Test report

Latest verification: 2026-12-21 (session 4). Environment: Windows, Node.js 24.24.0 from `%LOCALAPPDATA%\JobFinder\node-v24.24.0-win-x64`, TypeScript 7.0.2, Vitest 5.1.2, Vite 8.4.2.

## Latest result

| Check | Command | Result |
|---|---|---|
| Type-check + production build | `npm run build` | Passed. 139 modules transformed. `index-*.js` 404.45 kB (121.83 kB gzip), CSS 7.40 kB (2.37 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip). |
| Full test suite | `npm test -- --reporter=dot` | Passed. 46 files, 1804 passed, 3 skipped. Duration ~44.7 s. |
| Availability/profile targeted tests | `npx vitest run packages/shared/src/candidate.test.ts apps/server/src/http/profile.test.ts apps/server/src/modules/discovery/store.test.ts --reporter=verbose` | Passed. 3 files, 18 passed (4 new tests). |
| Profile availability browser validation | Local Playwright + Chromium against temporary synthetic `DATA_DIR` at 375/390/768/1440 px | Passed. Dialog within viewport, document width matched viewport, no console/page errors; availability section, privacy hint, today status and fields present; overlap validation shown and second range saved/persisted while `personal.availability` remained intact. Mobile nav horizontal scroll intentional. |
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

## Baseline note

An earlier baseline run before v3 changes had 2 flaky failures under parallel load (`logging.test.ts` timeout and `processes.test.ts` ECONNREFUSED). Both passed in isolation (51 passed, 3 skipped). The latest full run passed cleanly. See `KNOWN_ISSUES.md` KI-01.

## Not run

- Production diagnosis or migration (no production access).
- Live provider network checks (keep tests offline and deterministic).
- Broader browser E2E flows (manual details, application state, CV generation); profile availability editing was browser-validated in session 4.
