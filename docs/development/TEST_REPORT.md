# Test report

Latest verification: 2026-12-21 (session 2). Environment: Windows, Node.js 24.24.0 from `%LOCALAPPDATA%\JobFinder\node-v24.24.0-win-x64`, TypeScript 7.0.2, Vitest 5.1.2, Vite 8.4.2.

## Latest result

| Check | Command | Result |
|---|---|---|
| Type-check + production build | `npm run build` | Passed. 139 modules transformed. `index-*.js` 399.11 kB (120.35 kB gzip), CSS 7.28 kB (2.34 kB gzip), `postal-mime` chunk 85.65 kB (30.35 kB gzip). |
| Full test suite | `npm test -- --reporter=dot` | Passed. 45 files, 1797 passed, 3 skipped. Duration ~46.3 s. |
| Store + synthetic description tests | `npx vitest run apps/server/src/modules/discovery/store.test.ts apps/server/src/modules/discovery/synthetic-descriptions.test.ts --reporter=verbose` | Passed. 2 files, 11 passed. |
| Web search/guidance tests | `npx vitest run apps/web/src/search.test.ts --reporter=dot` | Passed. 1 file, 12 passed. |
| Dashboard browser validation | Local Playwright + Chromium against temporary synthetic `DATA_DIR` at 375/390/768/1440 px | Passed. 5 synthetic cards rendered, page width matched viewport at every size, no console or page errors; evidence/lacunas headings, probability note, pending summary, excluded label and mismatch note present. Mobile nav horizontal scroll intentional. |
| Whitespace check | `git diff --check` | Clean. |

## Acceptance coverage

`apps/server/src/modules/discovery/acceptance.test.ts` preserves 40 tests:

- 36 evaluation scenarios covering junior roles, 0-3 years progression, 4+ years exclusion, preferred/optional/unknown experience, senior/leadership exclusions, mid-level stretch, unknown seniority, missing salary/schedule/contract, internships, unpaid work, shifts/on-call, remote Portugal eligibility, districts, finalist refusal, evidence tiers, unknown role/model/district, role mismatch, coverage thresholds, technical relevance, schedule conflicts and incomplete title-only facts.
- 4 mixed-title extraction scenarios (Junior/Senior ambiguity, Engineer I/II lower level, Graduate, Associate).

Additional acceptance coverage added in session 2:

- `store.test.ts` (6 tests): preference changes recalculate derived matches immediately without migration; profile evidence tiers change scores on next read; manual state/details survive preference changes and duplicate imports; rows stored before matching v3 recalculate on read; provider failure isolation with failed rate-limit timestamp retried later; repeated imports deduplicate, preserve manual work, keep longer user links, reopen closed listings and keep reposts separate.
- `synthetic-descriptions.test.ts` (5 tests): Greenhouse-shaped synthetic full description extracts controlled facts and reaches `good_match` without storing text/contact markers; SmartRecruiters-shaped 5-year mandatory requirement excludes; missing experience facts stay unknown and block confirmation; preferred-only years stay preferred and do not become mandatory; title facts combine with description hints.
- `search.test.ts` (+1 test): `matchGuidance()` distinguishes blocking gaps, mismatch note and ordinary informational questions.

## Baseline note

An earlier baseline run before v3 changes had 2 flaky failures under parallel load (`logging.test.ts` timeout and `processes.test.ts` ECONNREFUSED). Both passed in isolation (51 passed, 3 skipped). The latest full run passed cleanly. See `KNOWN_ISSUES.md` KI-01.

## Not run

- Production diagnosis or migration (no production access).
- Live provider network checks (keep tests offline and deterministic).
- Broader browser E2E flows (profile editing, manual details, application state, CV generation).
