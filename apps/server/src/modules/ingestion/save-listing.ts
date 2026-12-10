import { and, eq } from 'drizzle-orm';
import type { Database } from '../../database/client.ts';
import { jobListings, jobs } from '../../database/schema.ts';
import { FACTS_VERSION, type Listing, listingSchema } from '../facts/facts.ts';

export type SaveOutcome = 'created' | 'updated' | 'unchanged';

type StoredValues = Omit<typeof jobListings.$inferInsert, 'id' | 'jobId' | 'source' | 'externalId' | 'firstSeenAt'>;

/** Compared to tell a change from a repeat. When the listing was last seen is not a change. */
const COMPARED = [
  'url', 'completeness', 'locations', 'countryCode', 'workModel', 'employmentTypes', 'contracts', 'salaryMin', 'salaryMax',
  'salaryCurrency', 'salaryPeriod', 'salaryTax', 'facts', 'factsVersion', 'publishedAt', 'sourceUpdatedAt',
] as const satisfies readonly (keyof StoredValues)[];

/**
 * Creates or updates the listing. Call it inside writeTransaction.
 *
 * The listing is checked against the strict schema first: a field or value outside the fixed lists throws,
 * and nothing is written. The error names the field, never the value.
 */
export function saveListing(db: Database, input: Listing, now: Date): SaveOutcome {
  const listing = listingSchema.parse(input);
  const existing = db.orm
    .select()
    .from(jobListings)
    .where(and(eq(jobListings.source, listing.source), eq(jobListings.externalId, listing.externalId)))
    .get();

  // A short text says less than a complete one, so the facts of the complete one stay.
  const keepFacts = existing?.completeness === 'complete' && listing.completeness === 'incomplete';
  const values: StoredValues = {
    url: listing.url,
    completeness: keepFacts ? existing.completeness : listing.completeness,
    locations: listing.locations,
    countryCode: listing.countryCode,
    workModel: listing.workModel,
    employmentTypes: listing.employmentTypes,
    contracts: listing.contracts,
    salaryMin: listing.salary?.min ?? null,
    salaryMax: listing.salary?.max ?? null,
    salaryCurrency: listing.salary?.currency ?? null,
    salaryPeriod: listing.salary?.period ?? null,
    salaryTax: listing.salary?.tax ?? null,
    facts: keepFacts ? existing.facts : listing.facts,
    factsVersion: keepFacts ? existing.factsVersion : FACTS_VERSION,
    publishedAt: listing.publishedAt,
    sourceUpdatedAt: listing.updatedAt,
    lastSeenAt: now,
  };

  if (existing) {
    const changed = COMPARED.some((name) => JSON.stringify(existing[name]) !== JSON.stringify(values[name] ?? null));
    db.orm.update(jobListings).set(values).where(eq(jobListings.id, existing.id)).run();
    return changed ? 'updated' : 'unchanged';
  }

  // Another id is another vacancy. Without titles or texts, a repost cannot be recognised with certainty.
  const jobId = db.orm.insert(jobs).values({ createdAt: now }).returning().get().id;
  db.orm
    .insert(jobListings)
    .values({ ...values, jobId, source: listing.source, externalId: listing.externalId, firstSeenAt: now })
    .run();
  return 'created';
}
