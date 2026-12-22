# Engineering decisions

ADR-style records. Each decision describes context, the choice and its consequences. Add new decisions at the end; do not silently rewrite accepted decisions.

## ADR-001 — Local-first, private architecture

- **Date:** 2026-12-10 (established), reaffirmed 2026-12-21.
- **Status:** Accepted.
- **Context:** JobFinder handles private candidate data and CVs for one user on a private host.
- **Decision:** Keep the stack local: Fastify API on loopback, React/Vite frontend, SQLite via better-sqlite3/Drizzle, separate worker process, optional Groq and Chromium. No cloud database, queue infrastructure, vector database or paid services.
- **Consequences:** Simple operations and strong privacy, but the host must stay available for scheduled discovery and backups must be handled explicitly.

## ADR-002 — Candidate profile v2 is the source of truth

- **Date:** 2026-12-10 (established), reaffirmed 2026-12-21.
- **Status:** Accepted.
- **Context:** CV generation and matching need a consistent approved profile without hardcoded personal data.
- **Decision:** Store the structured profile in `data/cv/profile.json` using the strict v2 schema. Legacy profiles are converted without inventing facts. Skills carry explicit inclusion and professional-use flags.
- **Consequences:** No personal data in public source. Changes to the profile automatically affect derived matching on the next read.

## ADR-003 — Matching is derived on read and versioned in code

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** Matching rules evolve; storing stale computed matches would require backfills and could hide algorithm fixes.
- **Decision:** Recompute `evaluate()` from stored details on every inbox read. Keep `MATCH_VERSION` in `match.ts` and bump it whenever interpretation changes (currently 3).
- **Consequences:** No schema migration for matching changes; diagnostics can report the active version. CPU cost is acceptable for a private single-user dataset.

## ADR-004 — Blocking versus informational gaps

- **Date:** 2026-12-20 (introduced), refined 2026-12-21.
- **Status:** Accepted.
- **Context:** Missing facts were mixed together, causing suitable junior roles to disappear from the dashboard while unconfirmed eligibility could still look recommended.
- **Decision:**
  - Blocking gaps (unknown role, seniority, mandatory experience, work model, required office district, remote hiring in Portugal) keep the vacancy out of confirmed recommendations (`review_required`/`incomplete`).
  - Informational gaps (salary, hours, schedule, contract, finalist preference) add questions and lower coverage but never remove an otherwise suitable junior role from best matches.
- **Consequences:** Users see explicit questions instead of hidden exclusions. Confirmed exclusions still override everything.

## ADR-005 — Evidence tiers and preference-only skills

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** A skill selected as a preference could score 1.0, stronger than approved project evidence, which distorted technical relevance.
- **Decision:** With an approved profile, use 1.0 for professional use, 0.8 for profile skill evidence, 0.6 for public project/experience evidence and 0.3 for preference-only interest. The skill reason states when evidence is preference-only. Without any profile evidence array, preserve the legacy 1.0 preference fallback.
- **Consequences:** `technicalRelevance` better reflects verified evidence. Existing no-profile tests remain stable. `deriveCandidateMatchingEvidence` ignores skills disabled for matching, including their professional flag.

## ADR-006 — Confirmed role mismatch is never recommended

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** A vacancy for a role outside the candidate's selected roles could score 85 and become `recommended` when all other criteria were ideal.
- **Decision:** Keep the vacancy inspectable and non-excluded, but force status to `not_recommended` when the role is known and outside `preferences.roles`.
- **Consequences:** Best-match lists respect explicit role preferences. Other roles remain available through the "all roles" filter.

## ADR-007 — Unknown location facts block confirmation

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** A vacancy with unknown work model or a hybrid/on-site role without a district could not be checked against work-model and district preferences, yet could still appear as a best match.
- **Decision:** Treat unknown work model and missing office district for hybrid/on-site roles as blocking gaps. Do not exclude them; show them as `review_required`.
- **Consequences:** Confirmed best matches require enough location information. Missing location lowers coverage and adds a question but does not discard the opportunity.

## ADR-008 — ITJobs importer stays paused

- **Date:** 2026-12-10 (established), reaffirmed 2026-12-21.
- **Status:** Accepted.
- **Context:** Permission to process ITJobs listings was not clarified.
- **Decision:** Keep `npm run jobs:import` refusing to run and do not add ITJobs data to matching, AI or tests. `npm run itjobs:check` only checks the key without job data.
- **Consequences:** No ITJobs ingestion until permission is explicitly resolved.

## ADR-009 — Privacy-safe read-only diagnostics

- **Date:** 2026-12-20 (implemented), documented 2026-12-21.
- **Status:** Accepted.
- **Context:** Recommendation quality needs visibility into counts without exposing private vacancies or candidate data.
- **Decision:** `npm run jobs:diagnose` opens SQLite read-only with `query_only = ON` and prints only aggregate counts and fixed labels. It never prints titles, descriptions, contacts, profile fields or raw provider responses.
- **Consequences:** Safe to run locally with `DATA_DIR`; old schemas fail with a safe instruction to migrate.

## ADR-010 — Optional, explicit Groq usage

- **Date:** established; reaffirmed 2026-12-21.
- **Status:** Accepted.
- **Context:** AI can help tailor wording but must not invent facts, override exclusions or consume quota accidentally.
- **Decision:** Groq is opt-in per vacancy/profile entry, uses bounded requests and strict validation, falls back to local behavior, and is never used in tests with production quota. AI output is informational or draft only.
- **Consequences:** Core discovery, matching and CV rendering work fully offline.

## ADR-011 — No automatic application or messaging

- **Date:** established; reaffirmed 2026-12-21.
- **Status:** Accepted.
- **Context:** Career assistant must keep the candidate in control and respect platform terms.
- **Decision:** Never submit applications, contact recruiters, create accounts, or browse authenticated platforms automatically. Imported alerts are parsed locally and links are reviewed before saving.
- **Consequences:** Some providers remain manual-link or search-shortcut only.

## ADR-012 — SQLite remains the single local store

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** The repository targets a private single-user deployment.
- **Decision:** Keep SQLite as the only persistent database. Additive Drizzle migrations preserve existing data; tests use synthetic databases.
- **Consequences:** Simple backups and migrations, with single-writer constraints handled by short synchronous transactions and leases.
## ADR-013 — Dashboard explanations surface gaps without changing scores

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** Users could misread numeric scores as hiring probability, miss why a high-scoring role was `not_recommended`, and had to expand a mixed `<details>` block to find blocking gaps.
- **Decision:** Keep matching scores unchanged, but display an explicit "not probability of contracting" note, a mismatch warning when `not_recommended` has score >= 65, a visible "Excluída:" line, a visible "Para confirmar:" summary for blocking states, and structured evidence/lacunas headings inside details. The presentation logic lives in `matchGuidance()` and is unit-tested.
- **Consequences:** No matching semantics or schema change. Cards are clearer on mobile and desktop; the helper prevents UI text from drifting from status rules.

## ADR-014 — Synthetic end-to-end acceptance fixtures with mocked fetch

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** Matching unit tests did not exercise description fetch → extraction → queue merge → inbox matching, and live provider calls are forbidden for deterministic tests.
- **Decision:** Use temporary SQLite databases and synthetic provider-shaped JSON payloads with mocked global `fetch` to test full descriptions. Include privacy markers in synthetic text and assert they never reach stored rows. Test provider failure/dedup/repost behavior through `discover()`/`insert()` with injected loaders.
- **Consequences:** Offline deterministic coverage of real code paths without candidate data, network access or quota. Tests remain isolated per temporary directory and clean up afterwards.

## ADR-015 - Aggregate daily review summary and extractor-version stale flag

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** The dashboard needed a daily review summary and visibility into analyses produced by older extraction rules without exposing private vacancy data or forcing a schema migration.
- **Decision:** Derive `analysis.stale` on inbox read when a completed analysis (`analysed`, `partial`, `manual_review`) has `extractorVersion < FACTS_VERSION`. Build `Inbox.review` from aggregate counts only via `summarizeReview()` in `apps/server/src/modules/discovery/review.ts`; share `publishedToday()` and `isPromisingForMe()` in `@jobfinder/shared` so server and web agree on Lisbon-day and promising-role rules.
- **Consequences:** No schema migration; stale analyses are visible in summary, sidebar warning, report panel and per-card warning. Review output carries only numbers and fixed labels, never titles, descriptions, contacts, profile fields or raw responses. The existing "reanalyse incomplete" action already requeues older extractor versions.

## ADR-016 - Editable availability date ranges are additive and never override matching

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** The profile had a single short availability text and preferences had class times, but no date-ranged availability planning. Existing profile JSON files and matching semantics had to remain compatible.
- **Decision:** Add optional `personal.availabilityRanges` (`id`, inclusive ISO `start`/`end`, `kind` = `available|limited|unavailable`, optional short note; max 24) to profile v2 with strict validation (real dates, `start <= end`, unique ids, non-overlapping ranges). Persist additively in `data/cv/profile.json` with no SQLite migration; existing profiles parse unchanged. Edit it in "O meu CV" and keep `personal.availability` as the short CV line. The ranges stay private planning data: they are not rendered in CVs or sent to Groq, and matching ignores them so they cannot override hard exclusions. `availabilityForDate()` is a pure inclusive lookup helper.
- **Consequences:** Profiles remain backwards compatible and no schema migration is needed. Date ranges provide editor context (including today's Lisbon-date status) without changing scores, statuses or the 40 acceptance scenarios. Future matching integration would require explicit rules and a `MATCH_VERSION` bump.

## ADR-017 - Feedback signals only adjust ordering and never override exclusions

- **Date:** 2026-12-21.
- **Status:** Accepted.
- **Context:** The candidate's own decisions (saved, applied, ignored) should help order undecided vacancies, but must never act as hidden matching rules, override confirmed incompatibilities or change stored facts.
- **Decision:** Derive feedback on every read in `apps/server/src/modules/discovery/feedback.ts` with no schema migration and no new stored data. Saved (weight 1) and applied (weight 2) are positive examples; ignored (weight 1) is negative; items with hard exclusions are never examples and never annotated. Traits are controlled role/skills/work-model/district codes with ties left neutral. Similarity score is clamped to -100..100 (role ±40, skills ±40 weighted by vacancy skill fraction, model ±10, district ±5) and surfaced only when |score| >= 15 with a fixed reason stating it only adjusts order. Signals attach only to undecided `new`, non-closed, non-excluded, non-incomplete items; `review_required` may show the note while keeping its status and questions. The web `rankOpportunity()` uses strict status tiers with `feedbackAdjustment()` bounded to ±10 (`round(score / 10)`); `excluded` stays -100 and `not_recommended` stays fixed, so feedback cannot cross tiers. `Inbox.feedback` exposes only aggregate positive/negative counts and an active flag.
- **Consequences:** Match objects, scores, coverage, statuses, exclusions and unknown facts remain identical; `MATCH_VERSION` stays 3 and the 40 acceptance scenarios are untouched. The dashboard explains feedback on cards, sidebar and report. The heuristic is intentionally simple and non-persistent; future learning changes must keep the ordering-only and exclusion safeguards.

## ADR-018 - Reproducible local browser E2E with synthetic temporary data

- **Date:** 2026-12-22.
- **Status:** Accepted.
- **Context:** Main dashboard flows were browser-validated manually in sessions 4-5, but manual details, application state and CV flows lacked a repeatable local check.
- **Decision:** Add `scripts/e2e-local.mjs` exposed as `npm run test:e2e`. It requires a Node 24 build, creates a temporary `DATA_DIR` with a synthetic profile v2 and synthetic Cloudflare opportunities, starts the built API on loopback (default 4311, override `E2E_PORT` after a port preflight), serves the built web bundle from that API (no Vite or provider network calls), drives headless Playwright Chromium with a unique synthetic Tailscale login/origin, and removes the API process and temp directory afterwards. It covers manual conditions, application state transitions, deterministic local CV preview/edit/approval/archive/download, and 375/390/768/1440 px layout and console-error checks.
- **Consequences:** Repeatable offline browser coverage with no real candidate data, `data/`, Groq quota or external providers. `npm test` remains unit/integration only; the E2E command always builds first and needs local Chromium (or `CHROMIUM_PATH`) and a free loopback port.
