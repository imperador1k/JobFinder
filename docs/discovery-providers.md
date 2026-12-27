# Job discovery provider capabilities

This matrix describes integrations in this repository and the M2-01 audit of candidate providers; it is not a claim that every provider permits republication. JobFinder is a private, local/Tailscale application for one user; source content is not made public. Recheck provider terms before changing that deployment model.

Last provider audit: 2026-12-26 (session 11, M2-01), official provider documentation and terms only.

## Integrated providers

| Provider | Status | Access and authentication | Portugal / career-stage coverage | Rate, attribution and storage notes |
|---|---|---|---|---|
| Remotive | Integrated | Official public JSON API; no key | Remote feed; the adapter accepts explicit Portugal, Europe, EU or worldwide eligibility and identifies junior titles from the title | Poll at most every seven hours; link to the original Remotive listing and show source attribution. The API terms say listings are delayed 24 hours, advise at most four requests/day, require attribution, and prohibit submitting listings to third-party job sites. No descriptions are persisted. |
| Jobicy | Existing integration | Public JSON API; no key | Its feed supports a Portugal filter; eligibility still requires review where the API does not explicitly establish country eligibility | One successful poll per hour; retain its validated canonical URL. |
| SmartRecruiters | Existing employer-board integration | Public company postings API; no user credentials | Portugal postings for six configured employers | Requests are bounded and paginated; only fixed facts and identifiers are stored. |
| Greenhouse | Existing employer-board integration | Public board API; no user credentials | Portugal locations for five configured employers | Public board identifiers are configured per employer; no source descriptions are persisted. |
| Ashby | Existing employer-board integration | Public posting API; no user credentials | Three configured public boards; location and eligibility are reviewed from structured fields | Public board identifiers are configured per employer; no source descriptions are persisted. |
| Himalayas | Integrated | Official public JSON API; optional private server-side API key | Remote listings eligible for Portugal or worldwide; title-derived junior/seniority facts; no description analysis | Poll at most once per successful 24 hours; four search pages, two browse pages and eight tracked-job status checks; retain only controlled facts, dates, validated API `applicationLink` and expiry timestamp; show visible attribution; remove/expire closed jobs without losing manual state. |
| LinkedIn | Manual link / alert import only | User-provided job URLs or local `.eml` import; no login, cookies or authenticated scraping | User's own search alerts can cover Portugal and junior roles | No publicly accessible general job-search API was verified. The official LinkedIn APIs reviewed are partner-facing job-posting / ATS APIs. Imported mail is parsed locally and not retained. |
| Indeed | Manual link / alert import only | User-provided URLs or local `.eml` import | Portugal search is available on Indeed's site | No public job-search API or permitted automated collection was verified for this integration. |
| Net-Empregos | Manual link / alert import and search shortcut | User-provided listing links; no automated collection | Portuguese listings | No official public feed/API permission was verified for automated collection. |

## M2-01 candidate provider audit

### Himalayas — audit passed and M2-03 integrated

- **Official sources:** [Remote Jobs API Reference](https://himalayas.app/docs/remote-jobs-api) (published 2026-02-01), [API page](https://himalayas.app/api), [Terms](https://himalayas.app/terms), [robots.txt](https://himalayas.app/robots.txt).
- **Access and authentication:** Free public JSON API; no API key required, optional free key gives higher limits. Endpoints: `/jobs/api` (cursor browse, max 20/page), `/jobs/api/search` (keyword, country, company, seniority, employment type, timezone, sort, page) and `/jobs/api/companies/:company/jobs/:slug` (single-job status; `410` means closed/remove). Keyed limits are 60 requests/minute and 10,000 per UTC day per account (shared across keys); unkeyed requests share a public allowance. Keys are read-only, stored server-side only, never in browser code, URLs, source control or logs.
- **Permission:** Terms clause 113 permits personal and commercial integrations, including showing Himalayas jobs on an app you operate, without asking first, subject to its conditions. Clause 30A confirms public API use and single-user "Personal Agent" software acting for one user are not restricted by the scraping clauses when following published docs and rate limits.
- **Required conditions:** Every Apply action must use the API `applicationLink` (not a direct employer/ATS link); display visible Himalayas source credit/link; show jobs only on sites/apps you operate and do not pass them to third parties, other job boards/aggregators, Google Jobs or LinkedIn Jobs, including feeds or JobPosting structured data; cache where possible, respect limits and remove expired jobs; keep keys private and server-side.
- **Fields and storage boundary:** The feed includes title, company, salary, seniority, location/timezone restrictions, excerpt/HTML description, pubDate/expiryDate, `applicationLink` and `guid`. The adapter retains only controlled facts/codes, bounded dates and validated API `applicationLink`; descriptions, company marketing text and raw responses are discarded. Expired jobs are excluded; tracked jobs absent from bounded feed pages receive individual status checks and confirmed closed/not-found jobs are marked closed. Manual state/details are preserved.
- **Decision:** M2-03 is integrated under ADR-024. It uses mocked-fetch synthetic fixtures, privacy assertions, visible source attribution and conservative bounded polling (four search pages, two browse pages, eight status checks per successful 24-hour refresh). Re-audit if deployment becomes multi-user/public or terms change.

### Adzuna — conditional, not approved yet

- **Official sources:** [Developer overview](https://developer.adzuna.com/overview), [Search API docs](https://developer.adzuna.com/docs/search), [API Terms of Service](https://developer.adzuna.com/docs/terms_of_service).
- **Access:** Official search endpoint `GET /v1/api/jobs/{country}/search/{page}` with `app_id` and `app_key`; responses include title, description snippet, company, location, salary/contract/category, `redirect_url`, creation date and id. Registration provides keys; plan limits/features are shown in the account, with a free evaluation tier and paid personal/academic or commercial plans.
- **Permission:** Terms permit personal job search, publishing Adzuna ad listings with attribution, Jobsworth salary estimates, and personal/academic research. A commercial licence or written agreement is required for other uses, including showing listings behind a login/paywall, using full job descriptions, publishing derived figures (such as vacancy counts or average salaries), commercial analysis, resale or sales prospecting/lead generation. Live listings must be refreshed regularly and closed jobs removed; Adzuna must be acknowledged as the source with the required attribution/links.
- **Decision:** Not approved for implementation yet. JobFinder is private and behind Tailscale identity, derives aggregate counts in its learning plan and retains closed items for inspection, so the interaction with the personal-use exemption, attribution, closed-job removal and derived-figure rules needs a user Adzuna account/plan and explicit compliance design or written clarification. No adapter implemented.

### Remote OK — insufficient official detail

- **Official sources:** [Remote OK API](https://remoteok.com/api), [Remote OK legal terms](https://remoteok.com/legal).
- **Findings:** `https://remoteok.com/api` returns JSON (a metadata entry plus job entries) whose embedded API terms require a follow link back to the original Remote OK URL and visible "Remote OK" source mention; the logo requires written permission. The general legal page also requires a link back on the page/app screen using API data. Official sources reviewed did not state rate limits, storage/expiry rules or a formal API schema.
- **Decision:** Not fully verified; do not implement until missing rate-limit, storage and attribution details are confirmed officially.

### We Work Remotely — rejected for persistent local storage

- **Official source:** [API terms and guidelines](https://weworkremotely.com/api-terms-and-guidelines).
- **Findings:** The terms forbid building a competing job search/board service, require Apply routing through weworkremotely.com, limit use to API-exposed data and explicitly state that "Scraping, copying, saving, or storing our data is strictly prohibited."
- **Decision:** Incompatible with JobFinder's persistent controlled-fact storage; do not implement.

### EURES — not ready

- **Official source:** [EURES legal notice](https://eures.europa.eu/eures-legal-notice_en).
- **Findings:** Re-use of ELA website content is authorised if ELA is acknowledged as the source; the ELA/EURES logo requires prior written permission. No official public EURES API/feed documentation or permission for automated collection was verified.
- **Decision:** Manual/search-link path only; do not implement automation.

### Lever — not approved

- **Official sources:** [Lever Postings API](https://github.com/lever/postings-api), [README](https://raw.githubusercontent.com/lever/postings-api/master/README.md), [Lever Terms of Service](https://www.lever.co/agreements/tos).
- **Findings:** Public published-postings GET endpoints (`/v0/postings/SITE` global/EU, modes json/iframe/html, skip/limit/location/commitment) require an employer-specific site slug and no key for GET; the docs state all published postings are publicly viewable and may be scraped by third parties. POST application requests need an account API key and have a documented 2/second application rate limit. Official GET rate limits, attribution/storage/expiry rules were not verified, and the customer Terms restrict third-party/service-bureau and competitive use.
- **Decision:** Not approved; possible per-employer public board candidate only after clarification and explicit configuration, with offline synthetic tests.

### Recruitee — not ready

- **Official sources:** [Careers Site API introduction](https://docs.recruitee.com/reference/intro-to-careers-site-api.md), [Authentication](https://docs.recruitee.com/reference/authentication-1.md), [Feed documentation](https://docs.recruitee.com/docs/feed.md).
- **Findings:** Careers Site API calls require `X-Careers-Sites-Token`, generated per company user with the user's permissions (token deadline 2027-02-10), and cover only `/offers`, `/offers/:id` and `/offers/:offer_slug/candidates`; the XML offer feed and jobs widget are not covered by the token. Feed docs describe a job-board partner XML feed generated per job board with only published offers. No general public candidate feed permission was verified.
- **Decision:** Not ready; do not implement.

### The Muse — not ready

- **Official source:** [The Muse developers API URL](https://www.themuse.com/developers/api/v2).
- **Findings:** The old developers API URL no longer serves current API documentation (it resolves to the general site); no current official public API documentation or permission was verified.
- **Decision:** Not ready; do not implement.

### Landing.Jobs — rejected for persistent local storage

- **Official source:** [Landing.Jobs Terms of Service](https://landing.jobs/tos).
- **Findings:** Terms prohibit copying, reproducing, distributing, modifying, republishing, downloading, storing or transmitting platform material except normal browser cache, and prohibit software, scripts, robots or other automated means to scrape or copy the platform. No official public API was verified.
- **Decision:** Incompatible with persistent local collection; do not implement.

### Workable, Teamtailor, Personio and enterprise ATS

- **Workable:** [Documentation](https://workable.readme.io/) and [Terms](https://www.workable.com/terms) describe a customer recruiting-data API requiring account access tokens, not a public job-search feed.
- **Teamtailor:** [Documentation](https://docs.teamtailor.com/) and [Terms](https://www.teamtailor.com/terms-and-conditions/) are customer-facing and restrict copying/republishing service material; no public open candidate feed was verified.
- **Personio:** [Personio XML support article](https://support.personio.de/hc/en-us/articles/207576365-Integrate-jobs-from-Personio-into-your-website-via-XML) describes an employer XML feed for integrating a customer's own jobs into its website, not a general public candidate feed with permission for this use.
- **SAP SuccessFactors, BambooHR, Workday:** No official public candidate feed or permission for this private use was verified; official materials reviewed describe customer/enterprise ATS APIs.
- **Decision:** Not ready; do not implement without a new official audit and documented permission.

### Portuguese and EU portals

- **IEFP, Expresso Emprego, Sapo Emprego, Empregos Online and university portals:** No official public API/feed and automated-use permission was verified. Keep manual links and search shortcuts only.
- **ITJobs:** Remains paused until processing permission is resolved; `npm run jobs:import` continues to refuse to run.

## Official sources consulted in M2-01

- [Adzuna developer overview](https://developer.adzuna.com/overview), [search docs](https://developer.adzuna.com/docs/search) and [API terms](https://developer.adzuna.com/docs/terms_of_service).
- [Himalayas Remote Jobs API documentation](https://himalayas.app/docs/remote-jobs-api), [API page](https://himalayas.app/api), [Terms](https://himalayas.app/terms) and [robots.txt](https://himalayas.app/robots.txt).
- [Remote OK API](https://remoteok.com/api) and [legal terms](https://remoteok.com/legal).
- [We Work Remotely API terms and guidelines](https://weworkremotely.com/api-terms-and-guidelines).
- [EURES legal notice](https://eures.europa.eu/eures-legal-notice_en).
- [Lever Postings API](https://github.com/lever/postings-api) and [Lever Terms of Service](https://www.lever.co/agreements/tos).
- [Recruitee Careers Site API introduction](https://docs.recruitee.com/reference/intro-to-careers-site-api.md), [authentication](https://docs.recruitee.com/reference/authentication-1.md) and [feed documentation](https://docs.recruitee.com/docs/feed.md).
- [The Muse developers API URL](https://www.themuse.com/developers/api/v2).
- [Landing.Jobs Terms of Service](https://landing.jobs/tos).
- [Workable documentation](https://workable.readme.io/) and [Terms](https://www.workable.com/terms).
- [Teamtailor documentation](https://docs.teamtailor.com/) and [Terms](https://www.teamtailor.com/terms-and-conditions/).
- [Personio XML feed support article](https://support.personio.de/hc/en-us/articles/207576365-Integrate-jobs-from-Personio-into-your-website-via-XML).
- Previously verified sources: [Remotive public API documentation and terms](https://github.com/remotive-com/remote-jobs-api), [LinkedIn Talent APIs](https://learn.microsoft.com/en-us/linkedin/talent/), [Indeed developer documentation](https://docs.indeed.com/).

## Existing integration notes

The Remotive adapter reads only structured fields needed for role, location, employment type, publication time and the original job link. The text description and company information are not persisted. A seven-hour successful-poll interval limits calls to at most four in a rolling 24-hour period. Failed calls do not advance the successful-poll timestamp.

The LinkedIn path deliberately avoids account automation, session cookies, authenticated scraping and application submission. Users may import official alert messages as local `.eml` files or paste listing URLs; links are reviewed before saving and email content is discarded after parsing.
