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

## ADR-019 - Explicit preference history snapshots with normal-rule restore

- **Date:** 2026-12-23.
- **Status:** Accepted.
- **Context:** Preferences can be edited in the dashboard, but there was no way to review or restore earlier explicit values. Preference history must not weaken matching rules, invent facts, store extra personal content or automatically re-rank vacancies.
- **Decision:** Add an additive SQLite `preference_history` table via migration 0009 (`id`, integer `saved_at`, JSON-object `preferences` with a check constraint, and a `(saved_at, id)` index). `setPreferences(db, p, savedAt)` updates settings, inserts a snapshot only when the validated serialized preferences actually changed, and prunes to the newest 50 entries inside one immediate transaction; identical saves deduplicate. Add shared `preferenceHistoryEntrySchema` / `PreferenceHistoryEntry` types. Expose authenticated `GET /api/v1/discovery/preferences/history` (`{ items }`, newest-first) and `POST /api/v1/discovery/preferences/restore` with strict `{ id: positive integer }` validation, fixed 400/404 messages that echo no input, existing host/write-origin guards, and a new snapshot timestamp on restore. Unknown or corrupt snapshot ids are rejected without writes. Restoring calls the normal preferences update path, so inbox/matches recalculate under current rules and exclusions, blocking gaps and unknown facts stay authoritative. Snapshots contain only validated controlled preference codes/numbers/booleans (no notes, profile fields or vacancy content), and history has no automatic feedback or ranking effect. The Preferences dialog shows date/summary/current marker and an explicit restore button.
- **Consequences:** Preferences can be safely restored with full transparency and zero bypass of hard incompatibilities; `MATCH_VERSION` remains 3 and the 40 acceptance scenarios are untouched. Migration 0009 is additive and must run on the next authorised deployment; old local `data/jobfinder.db` stays untouched. History is capped at 50 and is intentionally explicit-only, not an autosaved draft log.

## ADR-020 - Optional Telegram daily aggregate notifications with private configuration

- **Date:** 2026-12-23.
- **Status:** Accepted.
- **Context:** Milestone 6 calls for optional reminders outside the dashboard. Telegram must remain disabled by default, never required for core operation, privacy-safe, testable without live credentials/quota and unable to expose secrets or candidate data.
- **Decision:** Implement optional Telegram notifications in `apps/server/src/modules/notifications/telegram.ts`. Configuration comes from `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and optional `TELEGRAM_DAILY_TIME` (default `07:00`) in the worker/CLI process environment, or from private `DATA_DIR/cv/.env.telegram` when no Telegram environment variable is set; any Telegram environment variable takes precedence. `TELEGRAM_ENABLED=true` is required and values are strictly validated with fixed error labels that echo nothing. The daily payload is fixed aggregate text derived only from `ReviewSummary` counts, sent to the fixed Telegram `sendMessage` endpoint with an 8-second timeout, no redirects and strict `{ ok: true }` validation; errors are contained as `false`. Additive migration 0010 creates singleton `telegram_state` storing only `last_sent_at`, `last_attempt_at` and `attempts`. At most one summary is sent per Europe/Lisbon day after the configured time; claim is atomic in an immediate transaction; failures retry at most three times per day, 15 minutes apart, then wait until the next day. The worker loads configuration once at startup, logs fixed labels only and isolates failures; failures never stop the worker. `npm run telegram:check` validates config and sends one fixed test message without loading `.env`. No HTTP route or browser UI exposes Telegram configuration.
- **Consequences:** Telegram remains optional and disabled by default; credentials stay out of SQLite, logs, errors, API responses and the browser. Tests use synthetic credentials and mocked `fetch`; no live network or quota is consumed. Migration 0010 is additive and pending the next authorised deployment; old local `data/jobfinder.db` stays untouched. Matching, `MATCH_VERSION = 3` and the 40 acceptance scenarios are unchanged. Notifications are aggregate daily summaries only, not real-time or per-vacancy alerts.


## ADR-021 - Truthful local application preparation without automatic submissions

- **Date:** 2026-12-23.
- **Status:** Accepted.
- **Context:** Milestone 7 calls for truthful cover-letter support, an application checklist and status history while keeping the profile as source of truth, personal data minimised and applications strictly manual.
- **Decision:** Add strict shared contracts (`APPLICATION_MANUAL_CHECKS`, `APPLICATION_CHECKLIST_IDS`, `ApplicationChecklistEntry`, `ApplicationStateHistoryEntry`, `CoverLetterDraft`, optional `Opportunity.checklist` / `stateHistory`). Additive migration 0011 creates `application_state_history` (`id`, `opportunity_key` FK cascade, controlled `state`, `changed_at`, index, check) and `application_checklist` (`opportunity_key`, controlled `item`, `checked_at`, composite primary key, check), storing only controlled codes/keys/timestamps. `buildApplicationChecklist()` derives `conditions` (done only for confirmed compatible `recommended`/`good_match` with no exclusion or closed warning; blocked for exclusions/closed; stretch/review_required/incomplete/not_recommended stay unchecked), `cv` (approved archived version), `applied` (`state === 'applied'`) and explicit manual ticks for `listing_reviewed` and `documents_ready`. Authenticated origin-protected routes provide strict `PATCH /api/v1/discovery/checklist { ref, item, done }` and `POST /api/v1/discovery/cover-letter { ref }`; `PATCH /api/v1/discovery/item` appends state history only when state changes. Cover-letter generation is deterministic Portuguese text from controlled vacancy facts and CV-visible approved profile entries only (skills with `includeInCv`, public projects/experience with `includeInCv`), cites only evidenced skills, lists unevidenced skills as gaps, omits contact details/private entries/original descriptions, is never persisted, leaves the profile file unchanged and returns 422 for missing/invalid profile or unknown role and 404 for unknown vacancy. UI adds manual checklist toggles, cover-letter generate/edit/copy/download `.txt`, evidenced skills/gaps and state history, with explicit manual-review/no-submission wording.
- **Consequences:** Applications remain fully manual and truthful; checklist, history and cover-letter drafts never change matching, feedback, review counts or `MATCH_VERSION` (stays 3), and the 40 acceptance scenarios are untouched. Migration 0011 is additive and pending the next authorised deployment; old local `data/jobfinder.db` stays untouched. Drafts are template-only without AI variants or automatic contact insertion; only two checklist items are manually tickable (KI-15).

## ADR-022 - Aggregate learnable skill gaps derived on read without automatic matching effect

- **Date:** 2026-12-23.
- **Status:** Accepted.
- **Context:** Milestone 8 calls for turning repeated gaps into a learning plan while keeping data aggregated, separating learnable gaps from confirmed incompatibilities and avoiding automatic matching/ranking side effects or new stored personal data.
- **Decision:** Add strict shared contracts in `packages/shared/src/discovery.ts` (`HARD_EXCLUSION_CATEGORIES`, `HardExclusionCategory`, `learnableSkillGapSchema`/`LearnableSkillGap`, `hardExclusionCountSchema`/`HardExclusionCount`, `skillGapsSummarySchema`/`SkillGapsSummary`, `Inbox.skillGaps`). Add `apps/server/src/modules/discovery/gaps.ts` exporting `summarizeSkillGaps(items, preferences, evidence)` and `LEARNABLE_GAP_LIMIT = 20`, called by `inbox()` after feedback. Relevant opportunities are open (`!closedAt`), not ignored, not excluded and without `match.exclusions`, with a known role included in `preferences.roles`. Hard-excluded opportunities (stored items with excluded status or exclusions) are counted separately by fixed exclusion category (deduplicated per opportunity; unknown reasons map to `OTHER`) and never contribute learnable gaps. With approved profile evidence, evidenced skills are `evidence.skills` (matching-enabled profile skills) plus `evidence.projectSkills` (public CV-visible project/experience tags); missing controlled `details.skills` are aggregated across relevant opportunities, sorted by opportunity count descending then skill code, capped at 20, with deterministic `techLabel()` label, topic `Estudar e praticar <label>` and integer share percentage. Without evidence, `profileAvailable` is false and `learnable` stays empty. No migration, table, profile change, automatic matching/ranking/feedback/application effect or `MATCH_VERSION` change. The sidebar panel labels the aggregate, shows separate confirmed-exclusion counts by category, and states that it only suggests study topics, is not an employment guarantee and does not alter scores or exclusions.
- **Consequences:** The learning plan is privacy-safe (controlled codes/labels/counts only, no titles, descriptions, contacts, profile fields or raw responses), deterministic and read-derived; `MATCH_VERSION` stays 3 and the 40 acceptance scenarios are untouched. The plan is heuristic aggregate guidance without personalised sequencing, course links or progress tracking (KI-16); future extensions must preserve aggregation, hard-exclusion separation and no hidden matching side effects.

## ADR-023 - Provider permission audit and Himalayas-only M2-03 scope

- **Date:** 2026-12-26.
- **Status:** Accepted.
- **Context:** M2-01 required verifying current official provider documentation and terms before adding discovery providers. JobFinder is a private, local/Tailscale, single-user app that stores only controlled facts and never uses authenticated scraping or automatic applications.
- **Decision:** Complete the M2-01 audit using official sources only and record the provider matrix in `PROVIDERS.md` and `docs/discovery-providers.md`. Himalayas is the only provider that passes the audit for a future M2-03 adapter, subject to its official conditions: terms clauses 113 and 30A permit personal and commercial integrations when using the public API in line with docs and rate limits; every Apply uses the API `applicationLink`; visible Himalayas source credit/link; jobs are shown only on the app the user operates and not passed to third parties, other job boards/aggregators, Google Jobs or LinkedIn Jobs; cache/refresh, respect limits and remove expired jobs; optional API keys stay private and server-side. Adzuna is not approved yet because personal-use permission interacts with behind-login/private display, derived figures, closed-job removal and account plan limits, and needs a user account/plan and explicit compliance design. Remote OK, Lever, EURES, Recruitee, Workable, Teamtailor, Personio, SAP SuccessFactors, BambooHR, Workday, The Muse, IEFP and other Portuguese/EU portals remain unverified/not ready due to missing or insufficient official API/feed permission, rate-limit, attribution or storage terms. We Work Remotely and Landing.Jobs are rejected for persistent local storage because their terms prohibit saving/storing or scraping/republishing platform data. Keep ITJobs paused and keep manual link/alert paths for unverified providers. No provider adapter or code change is made in M2-01.
- **Consequences:** M2-03 is unblocked only for a Himalayas adapter under the conditions above and must add offline deterministic synthetic tests, controlled-fact-only storage (discarding descriptions and raw responses), expiry/removal handling and visible source attribution/`applicationLink` behavior. All other new providers remain blocked until a new official audit/ADR; ITJobs remains paused. Re-audit if terms change or if the deployment model becomes multi-user/public.

## ADR-024 - Himalayas public API adapter

- **Date:** 2026-12-26.
- **Status:** Accepted.
- **Context:** M2-03 implements the only provider approved by ADR-023 while preserving the single-user/local privacy boundary and existing discovery/queue architecture.
- **Decision:** Add a Himalayas adapter using the documented public search, browse and single-job status endpoints only. Poll successful refreshes at most once per 24 hours; bound each refresh to four search pages, two browse pages and eight tracked-job status checks, with bounded retries and per-source failure isolation. An optional key is read only from server environment or private `DATA_DIR/.env.himalayas`; it never enters the browser, SQLite or logs. Parse only bounded, explicit fields; persist controlled role/seniority/workload/location facts, provider dates and a validated API `applicationLink`, discarding descriptions, excerpts, company/promotional fields and raw responses. Preserve the exact validated `applicationLink` for the Himalayas Apply action and show visible Himalayas attribution. Expired feed entries are excluded; stored tracked jobs absent from bounded feeds are checked individually, and confirmed closed/not-found records are closed without overwriting manual details or application state. Add additive migration 0012 for the successful-refresh timestamp and provider expiry date; test only with synthetic fixtures and mocked fetch.
- **Consequences:** Himalayas is integrated for this private single-user application under ADR-023 conditions; no other provider is approved by this change. Migration 0012 remains pending any authorised deployment. The refresh budget is intentionally conservative and may miss older listings outside the bounded page window; provider/API/terms changes require review before expanding or changing the adapter.
