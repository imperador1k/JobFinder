# Provider matrix

Detailed capability notes and official sources are in [`docs/discovery-providers.md`](../discovery-providers.md). This file tracks integration and permission status for planning.

## Integrated providers

| Provider | Type | Authentication | Rate / retention notes | Status |
|---|---|---|---|---|
| Remotive | Public JSON API | None | Successful polls at least 7 hours apart (max 4/day); attribution; original listing link retained; no descriptions persisted. | Integrated and tested. |
| Jobicy | Public JSON API | None | One successful poll per hour; Portugal filter; validated canonical URL retained. | Integrated and tested. |
| SmartRecruiters | Employer public postings API | None | Bounded pagination for six configured employers; controlled facts only. | Integrated. Description analysis supported. |
| Greenhouse | Employer public board API | None | Five configured employers; Portugal/location metadata; no descriptions persisted. | Integrated. Description analysis supported. |
| Ashby | Public posting API | None | Three configured public boards; original Ashby URL retained. | Integrated. Description analysis supported. |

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

## Not integrated — research only

IEFP, EURES, Landing.Jobs, Expresso Emprego, Sapo Emprego, Empregos Online, university portals, Remote OK, We Work Remotely, Himalayas, Adzuna, The Muse, Lever, Workable, Teamtailor, Recruitee, Personio, SAP SuccessFactors, BambooHR and Workday.

Do not implement an adapter until all of the following are verified and recorded in `DECISIONS.md`:

1. Official API/feed documentation and stable endpoints.
2. Terms permitting this private local use.
3. Authentication and credential handling (no secrets in Git or browser).
4. Rate limits and required attribution.
5. Storage rules: keep only controlled codes, bounded numbers and dates; discard descriptions/raw responses.
6. Offline deterministic tests with synthetic fixtures.

Never add authenticated scraping, fake accounts or platform automation.
