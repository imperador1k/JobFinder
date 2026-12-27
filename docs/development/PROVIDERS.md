# Provider matrix

Detailed capability notes, official source links and M2-01 audit findings are in [`docs/discovery-providers.md`](../discovery-providers.md). This file tracks integration and permission status for planning.

Last audit: 2026-12-26 (session 11, M2-01), official provider documentation and terms only. Recheck terms before changing the deployment model or adding an adapter.

## Integrated providers

| Provider | Type | Authentication | Rate / retention notes | Status |
|---|---|---|---|---|
| Remotive | Public JSON API | None | Successful polls at least 7 hours apart (max 4/day); attribution; original listing link retained; no descriptions persisted. | Integrated and tested. |
| Jobicy | Public JSON API | None | One successful poll per hour; Portugal filter; validated canonical URL retained. | Integrated and tested. |
| SmartRecruiters | Employer public postings API | None | Bounded pagination for six configured employers; controlled facts only. | Integrated. Description analysis supported. |
| Greenhouse | Employer public board API | None | Five configured employers; Portugal/location metadata; no descriptions persisted. | Integrated. Description analysis supported. |
| Ashby | Public posting API | None | Three configured public boards; original Ashby URL retained. | Integrated. Description analysis supported. |
| Himalayas | Official public JSON API + optional private API key | None required; optional server-side key (`HIMALAYAS_API_KEY` or `DATA_DIR/.env.himalayas`) raises limits | At most one successful refresh per 24h; four search pages + two browse pages + eight tracked-job status checks; controlled facts, dates and validated official `applicationLink` only; visible attribution; expired/closed jobs marked without losing manual state; no description analysis (title facts only). | Integrated and tested under ADR-023/024. |

## Manual or local-only paths

| Provider | Capability | Constraints |
|---|---|---|
| LinkedIn | User-provided listing links and local `.eml` alert extraction; portal search shortcut. | No login, cookies, authenticated scraping or application submission. |
| Indeed | User-provided links, local `.eml` extraction, portal search shortcut. | No automated collection verified. |
| Net-Empregos | User-provided links and search shortcut. | No official public feed/permission verified. |

## Paused

| Provider | Status | Reason |
|---|---|---|
| ITJobs | Paused | Processing permission not clarified. `npm run jobs:import` refuses to run; `itjobs:check` reads no job data. |

## M2-01 audit and M2-03 integration status

| Provider | Official docs | Permission summary | Conditions for M2-03 | Status |
|---|---|---|---|---|
| Himalayas | Public JSON API docs (`/jobs/api`, `/jobs/api/search`, single-job status lookup); no key required, optional free key raises limits. | Terms clauses 113 and 30A permit personal and commercial integrations, including displaying jobs on an app you operate, without prior approval. | Use API `applicationLink` for every Apply link; show visible Himalayas source credit/link; do not pass listings to third parties; cache/refresh and remove or expire closed jobs; keep optional API key private server-side; respect rate limits (keyed 60/min + 10,000/day; unkeyed shared public allowance); store only controlled facts and discard descriptions/raw responses; offline synthetic tests. | Audit passed; M2-03 adapter integrated and verified under ADR-024. |

## Conditional or not verified (do not implement)

| Provider | Official findings | Decision |
|---|---|---|
| Adzuna | Official search API docs use `app_id`/`app_key`; terms permit personal job search, publishing Adzuna listings with attribution, and personal/academic research. Commercial licence needed for behind-login/paywall listings, full descriptions, published derived figures, commercial analysis and other uses; live listings must be refreshed and closed jobs removed; account plan limits vary. | Not approved yet. Requires a user Adzuna account/plan and an explicit compliance design for attribution, freshness/closed-job removal and private local display; no adapter implemented. |
| Remote OK | Public `https://remoteok.com/api` returns JSON and embedded API terms require a follow link back to the Remote OK URL and visible "Remote OK" source mention; no logo without written permission. Official sources reviewed did not state rate limits, storage/expiry rules or a formal API schema. | Not fully verified; do not implement. |
| Lever | Official `lever/postings-api` documents public published-postings GET endpoints with modes json/iframe/html, no key for GET, and says published postings may be scraped by third parties; POST applications need an account API key and are rate-limited. Requires employer-specific board slugs; GET rate limits, attribution/storage/expiry terms and customer TOS third-party restrictions remain unresolved. | Not approved; possible per-employer board candidate only after terms clarification. |
| EURES | Legal notice authorises re-use with European Labour Authority (ELA) source acknowledgment and prohibits EURES/ELA logo use without permission. No official public API/feed documentation or automated-use permission was verified. | Not ready; manual/search-link path only. |
| Recruitee | Official Careers Site API requires a per-company `X-Careers-Sites-Token` with user scope (deadline 2027-02-10) and covers `/offers` endpoints; XML feed docs describe a job-board partner feed not covered by that token. No general public candidate feed permission verified. | Not ready. |
| Workable, Teamtailor, Personio, SAP SuccessFactors, BambooHR, Workday | Official documentation reviewed describes customer/employer ATS or career-site/XML feeds, not a general public candidate job-search feed with permission for this use. | Not ready; no public feed/permission verified. |
| The Muse | Old `themuse.com/developers/api/v2` URL no longer serves current API documentation; no current official public API docs verified. | Not ready. |
| IEFP, Expresso Emprego, Sapo Emprego, Empregos Online, university portals | No official public API/feed and automated-use permission verified. | Manual links/search shortcuts only. |

## Rejected for this storage/integration model

| Provider | Reason |
|---|---|
| We Work Remotely | Official API terms prohibit competing job-search/board use, require Apply routed through weworkremotely.com, and explicitly state that scraping, copying, saving or storing their data is strictly prohibited. Conflicts with persistent local controlled-fact storage. |
| Landing.Jobs | Official terms prohibit copying, reproducing, storing, republishing or scraping platform material except normal browser cache; no official public API verified. |

## Rules for future provider adapters

Do not implement an adapter until all of the following are verified and recorded in `DECISIONS.md`:

1. Official API/feed documentation and stable endpoints.
2. Terms permitting this private local use.
3. Authentication and credential handling (no secrets in Git or browser).
4. Rate limits and required attribution.
5. Storage rules: keep only controlled codes, bounded numbers and dates; discard descriptions/raw responses.
6. Offline deterministic tests with synthetic fixtures.

Only Himalayas passes the M2-01 audit and is integrated by M2-03, subject to the conditions above and ADR-024. Re-audit before adding any other provider or changing the private single-user deployment model. Keep ITJobs paused. Never add authenticated scraping, fake accounts or platform automation.
