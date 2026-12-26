import { type SQL, sql } from 'drizzle-orm';
import { type AnySQLiteColumn, blob, check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { JobFacts } from '../modules/facts/facts.ts';
import {
  COMPLETENESS, CONTRACTS, CURRENCIES, EMPLOYMENT_TYPES, type Location, SALARY_PERIODS, SALARY_TAXES, SOURCES,
  WORK_MODELS,
} from '../modules/facts/taxonomy.ts';

export type { Contract, EmploymentType } from '../modules/facts/taxonomy.ts';

const time = (name: string) => integer(name, { mode: 'timestamp_ms' });
const list = <T extends string>(name: string) => text(name, { mode: 'json' }).$type<T[]>().notNull();

/** The values are fixed lists from the code, never input, so writing them into the SQL is safe. */
function oneOf(column: AnySQLiteColumn, values: readonly string[]): SQL {
  return sql`${column} IN (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;
}
const isArray = (column: AnySQLiteColumn) => sql`json_valid(${column}) AND json_type(${column}) = 'array'`;

/** Lets the API show whether the separate worker process is alive. */
export const processHeartbeats = sqliteTable('process_heartbeats', {
  name: text('name', { enum: ['worker'] }).primaryKey(),
  beatAt: time('beat_at').notNull(),
});

/**
 * One vacancy. It has no details of its own: those stay in its listings, one per source, so a second
 * source can add information without overwriting the first.
 */
export const jobs = sqliteTable('jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  createdAt: time('created_at').notNull(),
});

/**
 * What one source says about a vacancy, in fixed values only. No column holds text from the source:
 * no title, company, description or original answer. Null, 'unknown' and empty lists mean "not stated".
 */
export const jobListings = sqliteTable(
  'job_listings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobId: integer('job_id').notNull().references(() => jobs.id),
    source: text('source', { enum: SOURCES }).notNull(),
    /** Digits only. */
    externalId: text('external_id').notNull(),
    /** Built from the id alone, so it carries no title. */
    url: text('url').notNull(),
    /** Whether the text was long enough to judge the vacancy. The text itself is not kept. */
    completeness: text('completeness', { enum: COMPLETENESS }).notNull(),

    locations: list<Location>('locations'),
    countryCode: text('country_code'),
    workModel: text('work_model', { enum: WORK_MODELS }).notNull(),
    employmentTypes: list<(typeof EMPLOYMENT_TYPES)[number]>('employment_types'),
    contracts: list<(typeof CONTRACTS)[number]>('contracts'),

    /** Exactly as published. The period says what the amounts mean; never read them without it. */
    salaryMin: integer('salary_min'),
    salaryMax: integer('salary_max'),
    salaryCurrency: text('salary_currency', { enum: CURRENCIES }),
    salaryPeriod: text('salary_period', { enum: SALARY_PERIODS }),
    salaryTax: text('salary_tax', { enum: SALARY_TAXES }),

    /** Codes found in the text, checked by jobFactsSchema before every write. */
    facts: text('facts', { mode: 'json' }).$type<JobFacts>().notNull(),
    factsVersion: integer('facts_version').notNull(),

    publishedAt: time('published_at'),
    sourceUpdatedAt: time('source_updated_at'),
    firstSeenAt: time('first_seen_at').notNull(),
    lastSeenAt: time('last_seen_at').notNull(),
  },
  (table) => [
    uniqueIndex('job_listings_source_external_id').on(table.source, table.externalId),
    index('job_listings_job_id').on(table.jobId),
    // A second line of defence for code that skips listingSchema. The lists and facts are checked for their
    // shape only: their contents are checked by the strict schemas, so new codes need no migration.
    check(
      'job_listings_external_id_digits',
      sql`length(${table.externalId}) BETWEEN 1 AND 15 AND ${table.externalId} NOT GLOB '*[^0-9]*'`,
    ),
    check('job_listings_url_from_id', sql`${table.url} = 'https://www.itjobs.pt/oferta/' || ${table.externalId}`),
    check('job_listings_source', oneOf(table.source, SOURCES)),
    check('job_listings_completeness', oneOf(table.completeness, COMPLETENESS)),
    check('job_listings_work_model', oneOf(table.workModel, WORK_MODELS)),
    check('job_listings_country_code', sql`${table.countryCode} IS NULL OR ${table.countryCode} GLOB '[A-Z][A-Z]'`),
    check('job_listings_lists', sql`${isArray(table.locations)} AND ${isArray(table.employmentTypes)} AND ${isArray(table.contracts)}`),
    check('job_listings_facts', sql`json_valid(${table.facts}) AND json_type(${table.facts}) = 'object'`),
    check(
      'job_listings_salary_has_units',
      sql`(${table.salaryMin} IS NULL AND ${table.salaryMax} IS NULL)
        = (${table.salaryCurrency} IS NULL) AND (${table.salaryCurrency} IS NULL) = (${table.salaryPeriod} IS NULL)`,
    ),
    check(
      'job_listings_salary_values',
      sql`(${table.salaryCurrency} IS NULL OR ${oneOf(table.salaryCurrency, CURRENCIES)})
        AND (${table.salaryPeriod} IS NULL OR ${oneOf(table.salaryPeriod, SALARY_PERIODS)})
        AND (${table.salaryTax} IS NULL OR ${oneOf(table.salaryTax, SALARY_TAXES)})`,
    ),
  ],
);

/** One attempt to import everything from one source. */
export const sourceSyncs = sqliteTable(
  'source_syncs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    source: text('source', { enum: SOURCES }).notNull(),
    status: text('status', { enum: ['running', 'completed', 'failed'] }).notNull(),
    startedAt: time('started_at').notNull(),
    /** Last progress. A running import that stays silent for too long was interrupted. */
    activeAt: time('active_at').notNull(),
    finishedAt: time('finished_at'),
    created: integer('created').notNull().default(0),
    updated: integer('updated').notNull().default(0),
    unchanged: integer('unchanged').notNull().default(0),
    rejected: integer('rejected').notNull().default(0),
    /** Fixed text and numbers only. */
    error: text('error'),
  },
  (table) => [
    index('source_syncs_source_started_at').on(table.source, table.startedAt),
    // Two imports of one source can never run at once.
    uniqueIndex('source_syncs_one_running').on(table.source).where(sql`${table.status} = 'running'`),
  ],
);

// Separate from source-owned ITJobs listings. Never store messages, titles or tracking URLs.
export const opportunities = sqliteTable('opportunities', {
  key: text('key').primaryKey(),
  details: text('details').notNull(),
  state: text('state').notNull().default('new'),
  added: integer('added').notNull(),
  published: integer('published'),
  verifiedAt: integer('verified_at'),
  closedAt: integer('closed_at'),
  jobicyUrl: text('jobicy_url'),
  applicationUrl: text('application_url'),
  /** Provider-confirmed expiry timestamp in milliseconds, when published. */
  expiresAt: integer('expires_at'),
}, t => [
  check('opportunity_details', sql`json_valid(${t.details}) AND json_type(${t.details}) = 'object'`),
  check('opportunity_state', sql`${t.state} IN ('new','saved','applied','ignored')`),
]);

export const discoverySettings = sqliteTable('discovery_settings', {
  id: integer('id').primaryKey(),
  preferences: text('preferences'),
  report: text('report'),
  leaseUntil: integer('lease_until').notNull().default(0),
  jobicyChecked: integer('jobicy_checked'),
  remotiveChecked: integer('remotive_checked'),
  dailyCompletedAt: integer('daily_completed_at'),
  himalayasChecked: integer('himalayas_checked'),
}, t => [check('single_profile', sql`${t.id} = 1`)]);

/** Explicit saved preference snapshots. Only controlled codes and numbers are stored. */
export const preferenceHistory = sqliteTable(
  'preference_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    savedAt: integer('saved_at').notNull(),
    preferences: text('preferences').notNull(),
  },
  (table) => [
    index('preference_history_saved_at').on(table.savedAt, table.id),
    check(
      'preference_history_preferences',
      sql`json_valid(${table.preferences}) AND json_type(${table.preferences}) = 'object'`,
    ),
  ],
);

/** Explicit application state transitions. Controlled state codes and timestamps only. */
export const applicationStateHistory = sqliteTable(
  'application_state_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    opportunityKey: text('opportunity_key')
      .notNull()
      .references(() => opportunities.key, { onDelete: 'cascade' }),
    state: text('state', { enum: ['new', 'saved', 'applied', 'ignored'] }).notNull(),
    changedAt: integer('changed_at').notNull(),
  },
  (table) => [
    index('application_state_history_opportunity').on(table.opportunityKey, table.changedAt, table.id),
    check('application_state_history_state', sql`${table.state} IN ('new','saved','applied','ignored')`),
  ],
);

/** Explicit manual checklist ticks per vacancy. Controlled item codes and timestamps only. */
export const applicationChecklist = sqliteTable(
  'application_checklist',
  {
    opportunityKey: text('opportunity_key')
      .notNull()
      .references(() => opportunities.key, { onDelete: 'cascade' }),
    item: text('item', { enum: ['listing_reviewed', 'documents_ready'] }).notNull(),
    checkedAt: integer('checked_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.opportunityKey, table.item] }),
    check('application_checklist_item', sql`${table.item} IN ('listing_reviewed','documents_ready')`),
  ],
);

/** Singleton timestamps and counters for optional Telegram notifications. No secrets or profile data. */
export const telegramState = sqliteTable(
  'telegram_state',
  {
    id: integer('id').primaryKey(),
    lastSentAt: integer('last_sent_at'),
    lastAttemptAt: integer('last_attempt_at'),
    attempts: integer('attempts').notNull().default(0),
  },
  (table) => [
    check('telegram_state_singleton', sql`${table.id} = 1`),
    check('telegram_state_attempts', sql`${table.attempts} >= 0`),
  ],
);

export const opportunityAnalyses = sqliteTable(
  'opportunity_analyses',
  {
    opportunityKey: text('opportunity_key').primaryKey().references(() => opportunities.key, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    status: text('status', {
      enum: ['pending', 'processing', 'analysed', 'partial', 'failed', 'unavailable', 'retry_scheduled', 'manual_review'],
    }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    lastAnalysisAt: integer('last_analysis_at'),
    lastSuccessAt: integer('last_success_at'),
    attemptCount: integer('attempt_count').notNull().default(0),
    nextRetryAt: integer('next_retry_at'),
    extractorVersion: integer('extractor_version').notNull().default(0),
    failureReason: text('failure_reason', {
      enum: [
        'unsupported_source',
        'provider_not_found',
        'provider_forbidden',
        'provider_rate_limited',
        'provider_unavailable',
        'invalid_response',
        'empty_description',
        'description_too_short',
        'retry_exhausted',
      ],
    }),
    coverage: integer('coverage'),
    leaseUntil: integer('lease_until').notNull().default(0),
    manualInformation: integer('manual_information', { mode: 'boolean' }).notNull().default(false),
    manualFields: text('manual_fields', { mode: 'json' }).$type<string[]>().notNull().default([]),
  },
  (table) => [
    index('opportunity_analyses_due').on(table.status, table.nextRetryAt, table.createdAt),
    index('opportunity_analyses_source_due').on(table.source, table.status, table.nextRetryAt, table.createdAt),
    check(
      'opportunity_analysis_status',
      sql`${table.status} IN ('pending','processing','analysed','partial','failed','unavailable','retry_scheduled','manual_review')`,
    ),
    check(
      'opportunity_analysis_failure',
      sql`${table.failureReason} IS NULL OR ${table.failureReason} IN ('unsupported_source','provider_not_found','provider_forbidden','provider_rate_limited','provider_unavailable','invalid_response','empty_description','description_too_short','retry_exhausted')`,
    ),
    check('opportunity_analysis_coverage', sql`${table.coverage} IS NULL OR ${table.coverage} BETWEEN 0 AND 100`),
    check(
      'opportunity_analysis_manual_fields',
      sql`json_valid(${table.manualFields}) AND json_type(${table.manualFields}) = 'array'`,
    ),
  ],
);

export const analysisQueueSettings = sqliteTable(
  'analysis_queue_settings',
  {
    id: integer('id').primaryKey(),
    leaseUntil: integer('lease_until').notNull().default(0),
    lastSource: text('last_source'),
  },
  (table) => [check('analysis_queue_settings_singleton', sql`${table.id} = 1`)],
);

export const cvVersions = sqliteTable('cv_versions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  opportunity: text('opportunity').notNull().references(() => opportunities.key),
  created: integer('created').notNull(),
  photo: integer('photo', { mode: 'boolean' }).notNull(),
  pdf: blob('pdf', { mode: 'buffer' }).notNull(),
  /** Rows archived before the structured CV upgrade are approved legacy documents. */
  status: text('status', { enum: ['draft', 'approved'] }).notNull().default('approved'),
  method: text('method', { enum: ['local', 'groq_selection', 'groq_assisted'] }).notNull().default('local'),
  model: text('model'),
  templateVersion: integer('template_version').notNull().default(1),
  /** JSON content and explanation used for this exact PDF; nullable for legacy versions. */
  content: text('content'),
  explanation: text('explanation'),
  profileHash: text('profile_hash'),
}, t => [
  index('cv_by_job').on(t.opportunity, t.id),
  check('cv_status', sql`${t.status} IN ('draft','approved')`),
  check('cv_method', sql`${t.method} IN ('local','groq_selection','groq_assisted')`),
]);
