# Known issues

Open defects, limitations and operational risks. Do not hide failing tests or weaken assertions; record evidence and workarounds here.

## KI-01 — Full suite can time out under parallel load

- **Severity:** Medium.
- **Evidence:** During the 2026-12-21 baseline run, `apps/server/src/logging.test.ts` timed out (5000 ms) and `apps/server/src/processes.test.ts` hit `ECONNREFUSED` while the full suite ran. Both files passed in isolation (`51 passed, 3 skipped`). Later full runs passed all tests (latest: 46 files, 1804 passed, 3 skipped).
- **Likely cause:** Shared local ports/process startup and CPU contention under Vitest parallelism on this workstation.
- **Workaround:** Rerun the affected file(s) or the full suite; do not raise timeouts blindly or weaken assertions.
- **Next step:** Investigate whether a global setup/serialization for process/network tests is appropriate without slowing the suite excessively.

## KI-02 — Local development database predates current migrations

- **Severity:** Low (local data only).
- **Evidence:** `npm run jobs:diagnose` exits 1 with the safe message asking for `npm run db:migrate` when pointed at the old `data/jobfinder.db`.
- **Impact:** Local diagnosis does not reflect production until the user runs migrations. No data was modified.
- **Workaround:** With user intent only, stop API/worker, back up, run `npm run db:migrate`, then diagnose. Do not migrate the local DB as part of an unrelated change.

## KI-03 — Production metrics are unverified

- **Severity:** Medium (decision quality).
- **Evidence:** User-reported production snapshot (414 opportunities, 279 analysed, 134 partial, 1 failed; coverage buckets 9/125/167/112/unknown 1) has not been verified through read-only diagnostics.
- **Impact:** Cannot confirm real-world distribution or recommendation quality after MATCH_VERSION 3.
- **Next step:** After an authorised deployment and migration, run `npm run jobs:diagnose` with the production `DATA_DIR` and compare counts.

## KI-04 — Provider permissions and availability are not continuously verified

- **Severity:** Medium.
- **Evidence:** Live smoke checks were from December 2026; terms and APIs can change. New providers are not integrated.
- **Impact:** Discovery coverage is limited to SmartRecruiters, Greenhouse, public Ashby, Jobicy and Remotive, plus manual links/alerts.
- **Next step:** Recheck official documentation and permission before each new adapter; keep failed providers isolated.

## KI-05 — Broader browser/E2E flows are not automated

- **Severity:** Low (dashboard layout validated).
- **Evidence:** 2026-12-21 Playwright + Chromium validation against temporary synthetic data covered dashboard cards, daily review summary, stale-analysis visibility and the profile availability date-range editor at 375/390/768/1440 px with no console/page errors; page width matched viewport (mobile nav horizontal scroll is intentional). Manual details, application state and CV generation flows are not yet automated.
- **Next step:** Add reproducible local browser checks for those flows using temporary synthetic data only.

## KI-06 — Provider/repost edge cases beyond current tests

- **Severity:** Low.
- **Evidence:** Session 2 added provider failure isolation, rate-limit retry, deduplication, manual-state preservation, reopen and repost tests in `store.test.ts`, plus synthetic full-description fixtures in `synthetic-descriptions.test.ts`. Cross-source duplicate detection remains by source + external ID only (reposts with new IDs stay separate by design).
- **Next step:** If duplicate UX becomes a problem, add review-only duplicate hints without silently merging manual state.

## KI-07 — Role mismatch score can still appear high

- **Severity:** Low (mitigated in UI).
- **Evidence:** With a role outside preferences and otherwise ideal details, status is `not_recommended` and numeric score remains 85 because it reflects observed suitability, not preference matching. The card now explicitly explains this with a warning note; score remains visible for consistency.
- **Next step:** Keep the mismatch note visible whenever status is `not_recommended` with score >= 65.

## KI-08 — Dashboard explanation clarity

- **Severity:** Low (resolved 2026-12-21 for card explanations).
- **Evidence:** Card now states score is not probability of hiring, labels exclusions visibly, surfaces blocking "Para confirmar:" questions, and separates evidence/lacunas in structured details; `matchGuidance()` is unit-tested and card rendered at all four viewports without console errors.

## KI-09 — Optional integrations not implemented or not required

- **Severity:** Low.
- **Evidence:** Telegram notifications are not implemented. Mailbox/alert automation is not implemented beyond local `.eml` link extraction.
- **Impact:** Core operation is unaffected; these remain opt-in future milestones.

## KI-10 — Legacy preference fallback without profile evidence

- **Severity:** Low (semantics).
- **Evidence:** When `evaluate()` is called without an evidence object, preference skills still receive 1.0 so existing no-profile flows remain stable. With an approved profile, preference-only skills receive 0.3.
- **Next step:** Decide whether no-profile flows should always use the lower interest weight once the UI clearly reports that no profile evidence is available.

## KI-11 - Availability date ranges are informational only

- **Severity:** Low (scope limitation).
- **Evidence:** Structured `personal.availabilityRanges` are editable and persisted in profile v2 JSON, but `evaluate()` does not use them; `store.test.ts` asserts that adding ranges leaves matches, scores, review summary and hard exclusions unchanged.
- **Impact:** Date ranges help planning in the profile editor but do not filter or re-rank vacancies, and deliberately cannot override confirmed incompatibilities.
- **Next step:** If future matching uses date ranges (for example against vacancy start dates), add explicit rules and bump `MATCH_VERSION`; never let availability bypass hard exclusions.
