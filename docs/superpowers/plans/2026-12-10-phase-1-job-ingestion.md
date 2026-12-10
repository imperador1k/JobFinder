# JobFinder Phase 1: Job Ingestion

**Status (2026-12-10):** Implemented with data minimisation and tested with invented advertisements only. **Real listings are paused** until ITJobs says what may be processed and stored (criterion 9). Phase 1 is not complete.

**Goal:** Import ITJobs listings reliably, without duplicates, without inventing facts, and without keeping text from the source.

**Out of scope:** LinkedIn emails, AI, filters and scores, scheduling, CVs, new pages, deployment.

## Phase 0 findings

| Finding | Fix |
|---|---|
| A heartbeat in the future counted as `running` | More than 5 seconds ahead, or unreadable, is `stale` without a time (`http/health.route.ts`) |
| The Tailscale login could reach the log at `trace` | Every process uses `createLogger` (`logging.ts`). It keeps only known error fields and hides headers and raw packets at every level |
| A worker test proved little | The test now checks that nothing answers on the API port and reads the worker's write through another connection |

## What is known about the ITJobs API

| Subject | Finding | How it is known |
|---|---|---|
| Requests | `https://api.itjobs.pt/job/list.json` and `get.json`, `search.json`, plus `location/list.json`. The introduction says GET, the examples use POST; the service accepts both | Documentation; both tried |
| Authentication | `api_key` parameter on every request, including the list of places. Read-only keys are free and sent by email | Documentation |
| Errors | `{"error":{"message":…}}` with **status 200** for a missing or wrong key. 404 for an unknown method | Seen on the real service |
| Pagination | `page` and `limit`; the answer has `total`, `page`, `limit`, `results` | Documentation |
| Salary | `salary_min` and `salary_max`: annual gross EUR, 5,000 to 1,000,000; 0 or empty means none. The examples call them `salaryMin` and `salaryMax`. `wage` is deprecated | Documentation |
| Work model | 0 on-site, 1 remote, 2 hybrid. 0 is also the default | Documentation |
| Country | Defaults to the country of the site | Documentation |
| Location | 21 districts and regions, plus "International". The documentation shows the ids of only 8 | Documentation |
| Public address | `/oferta/<id>/<slug>`. `/oferta/<id>` redirects to it; a wrong slug is a 404 | Seen on the real site |
| Personal data | Clause 12 d) of the terms (2026-11-09) forbids using the site's information "para recolher ou armazenar dados pessoais de terceiros". The API has no separate terms | Terms of use |
| **Not known** | Largest `limit` above 500, rate limit, whether the order is guaranteed, whether dates follow Lisbon summer time, the ids of 13 places | Not documented |

### Seen with a real key on 2026-12-10, before the pause

This validation used the first design, which stored descriptions. Its database was deleted when the owner paused real listings.

- **Pagination:** 636 listings in 7 pages of 100, without repetitions. `limit` 500 was accepted. A page after the end is empty, with the same `total`.
- **Order:** newest `publishedAt` first, in the whole list. The oldest was about one month old.
- **Fields:** the salary fields are `salaryMin` and `salaryMax`, whole numbers or null. `locations` (missing in 96 listings), `types` (177) and `contracts` (357) can be absent.
- **Descriptions:** lists have the whole text. A single job (`get.json`) adds a hidden block with the caller's IP address and **the first half of the API key**. The adapter no longer requests single jobs.
- **Salary:** only 22 listings have one. Two public pages label the same amounts "Salário anual". Gross and EUR come from the documentation.
- **Work model:** 119 listings have 0. Of those texts, 31 mention hybrid, 60 remote and 61 on-site (some mention several), so 0 stays `unknown`.
- **Dates:** they fit Lisbon time, but in winter that equals UTC. Check again in summer.
- **Contacts:** 217 listings had an email address in the text, and about 82 of the 221 addresses looked like those of a person. Some texts name recruiters.
- **Duplicates:** a second import changed nothing. One identical repost had a new id.

## Data minimisation (approved by the owner on 2026-12-10)

**Why:** job texts can name people, and clause 12 d) forbids storing personal data of third parties. Removing emails and phone numbers is not enough, and names cannot be recognised reliably.

**Approaches considered:**

| Approach | Trade-off | Decision |
|---|---|---|
| A. Read the text in memory and keep only values from fixed lists | Misses unusual wording, which stays "unknown" | **Chosen** |
| B. The same, with Groq reading the text | Understands more, but sends the text, names included, to another company | Not before ITJobs answers |
| C. Use only the structured fields of the API | Safest, but loses technologies, experience and languages | Fallback if ITJobs objects to reading the text |

**Rules:**

- **Only fixed values are stored:** codes from `modules/facts/taxonomy.ts`, bounded numbers, booleans and dates. No title, company name or id, description, original answer, excerpt or unmatched word.
- **The text never leaves `normalizeItem`.** `extractFacts` builds its result from the word lists, never from the input, so a name in the text cannot reach it.
- **Strict schemas at two points.** `jobFactsSchema` checks every extraction, and `listingSchema` checks every listing in `normalizeItem` and again before it is written. Both refuse unknown fields and values. Their errors name the field, never the value. A value they would refuse costs that field (or that listing), never the import.
- **The database checks again, partly.** CHECK constraints refuse text in the id, address, work model, completeness, country and salary units. For the place, contract and fact columns they check only the shape (a JSON list or object): their contents are checked by the schemas, so that new codes need no migration.
- **Errors and logs carry fixed text only.** What ITJobs writes in an error is never repeated, an id is logged only if it is made of digits, and a failed extraction gives UNKNOWN without logging its error. Logged errors keep their own message, but only the type and code of their causes, because a library's message can quote what it read.
- **The pause is checked twice:** by the two commands, and by the client, which asks for listings only from a server on this computer (the imitation in the tests), whatever the spelling of the address. The client also refuses addresses without `https://`, except on this computer, so the key is never sent unencrypted.
- **Startup errors** show the message of a cause only when it has a code (system and SQLite errors). Other causes are shown by type.
- **Address:** `https://www.itjobs.pt/oferta/<id>`, without the title. ITJobs redirects it to the advertisement.
- **Places are read by name** against the 21 known districts and regions, because most of their ids are not documented. An unknown name is not stored.

**How the text is read** (`modules/facts/extract-facts.ts`):

- Roles and seniority come from the title only. In descriptions those words describe colleagues as often as the job. Two seniorities in a title give UNKNOWN.
- Headings such as "Requisitos" or "Valorizamos" set REQUIRED or PREFERRED for the lines below them. Words in the sentence, such as "obrigatório" or "valorizado", take precedence. Contradicting words give MENTIONED.
- A negation ("não", "sem", "without") removes the values after it until the end of its clause. "Não é obrigatório" is never REQUIRED.
- Benefits ("Oferecemos") give no requirements. Only work models, often listed there, are read from them.
- Experience comes from sentences that say "experiência" and are not about the company. Different amounts give no amount.
- A language counts only in a sentence about languages, with the nearest level word.
- Phrases with another meaning, such as "suporte remoto" or "Apache Kafka", hide their words.

**Stored values** (`job_listings`): id, vacancy, source, ITJobs id, address, completeness (whether the text had at least 300 characters), places, country, work model, contract types, salary with currency, period and tax, `facts` and its version, publication and update dates, and when the listing was first and last seen.

`facts` holds roles, seniority, years of experience, education, technologies, certifications, languages with level, responsibilities, work requirements (shifts, on-call, travel, driving licence and others), work models named in the text, and the language of the advertisement. Each education, technology, certification and language is REQUIRED, PREFERRED or MENTIONED. These serve matching (Phase 2) and the choice of what a CV highlights (Phase 5). A CV takes its wording only from the owner's own profile.

**What is lost:** the advertisement's wording, recognition of reposts with a new id, and Groq extraction until ITJobs answers.

## Decisions

- **Real listings are paused in code** (`modules/sources/itjobs/permission.ts`). `npm run jobs:import` stops before reading the key or opening the database. `npm run itjobs:check` asks only for the list of places, which checks the key without returning job data, and prints counts. When the pause ends, it also asks for one listing, and prints counts and codes only.
- **Every import reads every page.** The order is not guaranteed, and old listings can change. The whole real list took 6 seconds.
- **Dates are read as Lisbon time.** This is an assumption.
- **Amounts outside the documented salary range are not used,** because they could be monthly.
- **An item is rejected only without a usable id or title.** Any other field that cannot be understood counts as not stated, and its name is reported in the log.
- **`jobs` is the vacancy and `job_listings` is what one source says about it.** Another id is another vacancy: without titles or texts, a repost cannot be recognised with certainty.
- **A listing is "updated" when a stored value changes.** A changed text that gives the same values is no change. A short text never replaces the facts of a complete one.
- **A failed import keeps the pages already saved.** `source_syncs` records each import, and its index prevents two at once. One that is silent for 15 minutes counts as interrupted.

## Remaining limitations

- **ITJobs has not confirmed** that its listings may be processed in memory, or that the derived facts may be stored.
- **The extractor has been tested only with invented descriptions.** How many facts it finds in real advertisements is not known.
- **Reposts with a different id are not recognised** as the same vacancy. Titles, companies and texts are not stored, so there is nothing reliable to compare.
- **No real listing has been imported with this design.** The only real import used the first design, and its database was deleted.
- **Points of the second review left as they are,** because no current path reaches them. A `ZodError` from saving would log the names of unknown fields, which only the code sets. `source_syncs.error` and the salary amounts have no database check; the code writes only fixed messages and checked amounts.
- **The last check in `normalizeItem` cannot be reached from ITJobs data,** because every value it covers is checked earlier. `modules/ingestion/final-check.test.ts` reaches it by simulating faults in `completenessOf` and `parseLisbonTime`.

## Acceptance criteria

1. The three Phase 0 findings are fixed, each with tests that failed before. **Met.**
2. Importing twice creates no duplicates; changes are updated. **Met with invented advertisements.** The earlier real validation used the first design.
3. Amounts always have currency and period; defaults of the API are never stored as facts. **Met.**
4. Rate limits, timeouts, broken answers and interruptions end in a recorded state from which the next import recovers. **Met with the imitation.**
5. The key never reaches addresses, logs, the database or the API process. **Met.**
6. The whole suite passes on Windows and Ubuntu without contacting ITJobs. **Met.**
7. No text from the source reaches the database, logs or errors. **Met with invented advertisements** that have names in every field (`modules/ingestion/privacy.test.ts`). The test also checks every stored text value and field name against the fixed lists and the known error messages. An independent review found no leak; its findings were fixed.
8. `npm run itjobs:check` reads the key from `.env` and the key is accepted. **Open:** `.env` did not exist at the last check.
9. ITJobs confirms what may be processed in memory and stored, including titles and company names. **Open.** Until then: no request that returns listings, no real imports, nothing sent to Groq or another AI service, and no real advertisements in tests.
10. The extractor is measured on real advertisements. **Open,** after criterion 9.
