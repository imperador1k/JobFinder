# Matching architecture

Source of truth: `apps/server/src/modules/discovery/match.ts` (`evaluate`, `MATCH_VERSION`), shared contracts in `packages/shared/src/discovery.ts` and evidence derivation in `packages/shared/src/candidate.ts`.

## Core principles

- Matching is **derived on every read** from stored `Details`, `Preferences` and optional `CandidateMatchingEvidence`. No match result is persisted.
- `MATCH_VERSION` is bumped when interpretation changes (currently **3**). No database migration is required.
- **Unknowns never earn points.** Scores are normalised over observed criteria only.
- **Scores are not probabilities** of employment or hiring.
- **Confirmed hard exclusions override scores and recommendations.**
- Missing facts are split into **blocking** and **informational** gaps.

## Inputs

### Vacancy details
Controlled codes extracted from titles/descriptions or confirmed manually: role, seniority, skills, district, work model, Portugal eligibility, contract, paid status, confirmed minimum pay, workload, hours, end time, class/exam period, experienced requirements, finalist policy.

### Preferences
Selected roles, skills, districts, work models, professional years, class start, practical class start, commute minutes and daily-search options.

### Candidate evidence
Derived from approved profile v2:
- `skills`: tags from skills enabled for matching (`includeInMatching ?? includeInCv`).
- `professionalSkills`: matching-enabled skills with `professionalUse`.
- `projectSkills`: tags from public projects/experience entries included in CV.
- `education`, `languages`: available for future use.
Projects/homelab/freelance never become corporate professional years.
Profile `personal.availability` and structured `personal.availabilityRanges` are private planning data; they are not inputs to `evaluate` and never override hard exclusions or scores.

## Weights

Total 100:

| Criterion | Weight | Notes |
|---|---|---|
| Preferred role | 15 | Known mismatch earns 0 and forces `not_recommended`. |
| Skills with evidence | 15 | Fraction = average evidence tier across vacancy skills. |
| Seniority | 10 | Senior/leadership exclusion; mid = 0.5; unknown blocks. |
| Mandatory professional experience | 5 | Only `REQUIRED` entries count; preferred/optional/unknown never become mandatory. |
| Finalist admission | 5 | `no` excludes; `unknown` is informational. |
| Schedule and commute | 20 | Fixed hours, class/exam period, practical vs theory conflict, travel. |
| Work model and location | 15 | Remote from Portugal = 1.0; hybrid = 0.85; on-site = 0.6. Unknown/missing required location blocks. |
| Contract type | 5 | Services adds a question; missing is informational. |
| Confirmed pay/minimum | 10 | Requires `paid=yes` and `minimumConfirmed=yes`; unpaid or confirmed below minimum excludes. |

Coverage is the sum of assessed weights. A numeric score exists only when there is no exclusion, role is known and coverage >= 60.

## Evidence tiers (MATCH_VERSION 3)

With an approved profile (evidence object present):

| Evidence | Fraction |
|---|---|
| Professional use of skill | 1.0 |
| Profile skill evidence | 0.8 |
| Public project/experience evidence | 0.6 |
| Preference-only interest | 0.3 |

Preference-only skills never outrank project evidence. Reasons text distinguishes skills with evidence from preference-only ones. Without any profile evidence object, the legacy preference weight 1.0 is preserved for no-profile flows (see KI-10).

`technicalRelevance` normalises technical points (role 40 + skills 60) over observed technical criteria only. `technicalCoverage` reports which share of technical signals was observed. It can be present on excluded roles and is null only when neither role nor skills are observed.

## Blocking vs informational gaps

### Blocking (cannot become confirmed best match)
- Unknown role.
- Unknown seniority.
- Unknown mandatory experience (including mixed known + unknown entries).
- Unknown work model.
- Missing office district for hybrid/on-site roles.
- Remote role with unconfirmed hiring in Portugal.

These produce `review_required` when a score exists, or `incomplete` when coverage/role is insufficient. They are not exclusions.

### Informational (questions + lower coverage only)
- Salary/pay/minimum not stated.
- Workload/hours/end time/period not stated.
- Services contract.
- Finalist preference unknown.
- Exam-period reminder.

They never remove an otherwise suitable junior role from best matches.

## Confirmed exclusions

- Senior/leadership seniority (`SENIOR`, `STAFF`, `LEAD`, `PRINCIPAL`, `MANAGER`, `DIRECTOR`).
- Mandatory experience >= 4 years.
- Unpaid work (`paid=no`).
- Confirmed below applicable minimum (`minimumConfirmed=no`).
- Mandatory rotating shifts, night work or regular on-call.
- Work model outside preferences.
- Remote role not allowed from Portugal.
- Office district outside preferred districts (hybrid/on-site only; remote ignores district).
- Confirmed refusal of finalists (`finalYear=no`).

Excluded items keep `score: null`, retain reasons/questions/technical relevance, and remain inspectable in the excluded filter.

## Statuses and eligibility

- `eligibility`: `eligible`, `stretch`, `excluded`, `unknown`.
- `status`:
  - `excluded`: confirmed incompatibility.
  - `incomplete`: insufficient facts for a score.
  - `review_required`: blocking gap (or unconfirmed mandatory experience).
  - `stretch`: mandatory 1-3 years above candidate or mid-level seniority.
  - `not_recommended`: role mismatch or score below 65.
  - `good_match`: score >= 65 (and not otherwise blocked).
  - `recommended`: score >= 85 and coverage >= 80% (no blocking gap, no mismatch, not stretch/mid).

Junior-first ranking in the web app adds a small `juniorBoost` for internship/trainee/entry/graduate/associate/engineer I/level 1/junior. "Promising" cards are `review_required`, `eligibility=unknown`, no exclusions, preferred role and technical relevance >= 60.

## Feedback signals (ordering only)

`apps/server/src/modules/discovery/feedback.ts` derives a feedback signal on every read from the candidate's explicit decisions; no schema migration or stored data is added. Saved (weight 1) and applied (weight 2) decisions are positive examples; ignored (weight 1) is negative. Items with hard exclusions are never learned from or annotated. Traits are controlled role, skills, work-model and district codes; tie counts are neutral.

The bounded similarity score (-100..100) combines role ±40, skills ±40 weighted by the fraction of vacancy skills, model ±10 and district ±5, and is surfaced only when |score| >= 15 with a fixed reason. It attaches only to undecided `new`, non-closed, non-excluded, non-incomplete items; `review_required` items may show the note while keeping their status and questions. `Inbox.feedback` contains only aggregate positive/negative counts and `active`.

The dashboard's `rankOpportunity()` in `apps/web/src/search.ts` keeps strict status tiers and applies `feedbackAdjustment()` (clamped ±10, `round(score / 10)`) as a within-tier tie-breaker. `excluded` always ranks at -100 and `not_recommended` stays fixed. Feedback never changes `evaluate()` results, scores, coverage, statuses, `MATCH_VERSION` or the 40 acceptance scenarios.

## Preference history (explicit, no automatic effect)

Migration 0009 stores timestamped snapshots of validated preferences in `preference_history` only when an explicit save changes them, retaining the newest 50 entries. `GET /api/v1/discovery/preferences/history` lists entries newest-first and `POST /api/v1/discovery/preferences/restore` requires an explicit version id with strict validation.

Restoring a snapshot is a normal preferences update: matches are recalculated from stored details using the current rules, so confirmed exclusions remain excluded with `score: null`, role mismatch remains `not_recommended`, blocking gaps keep `review_required`/questions and unknown facts stay unknown. Stored snapshots contain only controlled preference fields; history itself is never fed into `evaluate()` or feedback ranking automatically and does not change `MATCH_VERSION` (stays 3).

## Application preparation does not alter matching

Checklist derivation (`buildApplicationChecklist()`), explicit manual ticks (`application_checklist`) and state history (`application_state_history`) are separate from `evaluate()`, feedback and review aggregation. Conditions are marked done only for confirmed compatible `recommended`/`good_match` results; exclusions and closed vacancies mark conditions blocked; `stretch`, `review_required`, `incomplete` and `not_recommended` remain unchecked and unblocked. Cover-letter drafts use only CV-visible approved profile evidence and controlled vacancy facts, never change stored details or matches, and nothing is submitted automatically. `MATCH_VERSION` stays 3 and the 40 acceptance scenarios are unchanged.

## Learning plan does not alter matching

Aggregate learnable skill gaps (`summarizeSkillGaps()` in `modules/discovery/gaps.ts`) are derived separately on every inbox read from controlled skill codes of relevant open opportunities and approved profile/project evidence. Hard-excluded opportunities never contribute learnable gaps and are counted separately. The summary never changes `evaluate()` results, scores, coverage, statuses, feedback, application data, `MATCH_VERSION` (stays 3) or the 40 acceptance scenarios.

## Acceptance tests

`apps/server/src/modules/discovery/acceptance.test.ts` preserves 40 required scenarios:
- 36 evaluation scenarios (eligibility, gaps, evidence tiers, location, role mismatch, technical relevance, incomplete data).
- 4 mixed-title extraction scenarios.

Regression tests are also in `match.test.ts`, `diagnose.test.ts` and `packages/shared/src/candidate.test.ts`. Never remove scenarios or weaken assertions.
