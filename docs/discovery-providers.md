# Job discovery provider capabilities

This matrix describes integrations in this repository, not a claim that every provider permits republication. JobFinder is a private, local/Tailscale application; source content is not made public. Recheck provider terms before changing that deployment model.

| Provider | Status | Access and authentication | Portugal / career-stage coverage | Rate, attribution and storage notes |
|---|---|---|---|---|
| Remotive | Integrated | Official public JSON API; no key | Remote feed; the adapter accepts explicit Portugal, Europe, EU or worldwide eligibility and identifies junior titles from the title | Poll at most every seven hours; link to the original Remotive listing and show source attribution. The API terms say listings are delayed 24 hours, advise at most four requests/day, require attribution, and prohibit submitting listings to third-party job sites. No descriptions are persisted. |
| Jobicy | Existing integration | Public JSON API; no key | Its feed supports a Portugal filter; eligibility still requires review where the API does not explicitly establish country eligibility | One successful poll per hour; retain its validated canonical URL. |
| SmartRecruiters | Existing employer-board integration | Public company postings API; no user credentials | Portugal postings for six configured employers | Requests are bounded and paginated; only fixed facts and identifiers are stored. |
| Greenhouse | Existing employer-board integration | Public board API; no user credentials | Portugal locations for five configured employers | Public board identifiers are configured per employer; no source descriptions are persisted. |
| Ashby | Existing employer-board integration | Public posting API; no user credentials | Three configured public boards; location and eligibility are reviewed from structured fields | Public board identifiers are configured per employer; no source descriptions are persisted. |
| LinkedIn | Manual link / alert import only | User-provided job URLs or local `.eml` import; no login, cookies or authenticated scraping | User's own search alerts can cover Portugal and junior roles | No publicly accessible general job-search API was verified. The official LinkedIn APIs reviewed are partner-facing job-posting / ATS APIs. Imported mail is parsed locally and not retained. |
| Indeed | Manual link / alert import only | User-provided URLs or local `.eml` import | Portugal search is available on Indeed's site | No public job-search API or permitted automated collection was verified for this integration. |
| Net-Empregos | Manual link / alert import and search shortcut | User-provided listing links; no automated collection | Portuguese listings | No official public feed/API permission was verified for automated collection. |
| IEFP, EURES, Landing.Jobs, Expresso Emprego, Sapo Emprego, Empregos Online and university portals | Not integrated | Research candidates; no authenticated access performed | Potentially relevant Portugal / EU opportunities | No stable public API/feed with verified automated-use permission was established in this increment; search links and user-provided listings remain available. |
| Remote OK, We Work Remotely, Himalayas, Adzuna, The Muse, Lever, Workable, Teamtailor, Recruitee, Personio, SAP SuccessFactors, BambooHR and Workday | Not integrated | Not verified for this repository | Provider-specific | No adapter is claimed. Verify current official API access, terms, geography, rate limits and data-use permissions before implementation. |

## Official sources consulted

- [Remotive public API documentation and terms](https://github.com/remotive-com/remote-jobs-api)
- [LinkedIn Talent APIs](https://learn.microsoft.com/en-us/linkedin/talent/)
- [Indeed developer documentation](https://docs.indeed.com/)

The Remotive adapter reads only structured fields needed for role, location, employment type, publication time and the original job link. The text description and company information are not persisted. A seven-hour successful-poll interval limits calls to at most four in a rolling 24-hour period. Failed calls do not advance the successful-poll timestamp.

The LinkedIn path deliberately avoids account automation, session cookies, authenticated scraping and application submission. Users may import official alert messages as local `.eml` files or paste listing URLs; links are reviewed before saving and email content is discarded after parsing.
