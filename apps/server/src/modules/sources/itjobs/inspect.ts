import type { ItJobsClient } from './client.ts';
import { locationOf, normalizeItem } from './normalize.ts';

export interface InspectOptions {
  /** Whether one real listing may be requested. While listings are paused, only places are. */
  readListing: boolean;
}

/**
 * Checks the key with as few requests as possible. The first one returns places only. The second, when
 * allowed, returns one listing. The report has counts, codes and field names, never text from a listing.
 */
export async function inspectItJobs(client: ItJobsClient, signal: AbortSignal, { readListing }: InspectOptions) {
  const { results } = await client.listLocations(signal);
  const unrecognised = results.map(({ name }) => name).filter((name) => locationOf(name) === undefined);
  const report = {
    keyAccepted: true,
    places: {
      received: results.length,
      recognised: results.length - unrecognised.length,
      // Counted, not shown: the list is not supposed to hold anything else.
      unrecognised: unrecognised.length,
    },
  };
  if (!readListing) return { ...report, listing: 'not requested: real listings are paused' as const };

  const page = await client.listJobs(1, 1, signal);
  const [first] = page.results;
  const fields = typeof first === 'object' && first !== null ? Object.keys(first).sort() : [];
  const normalized = first === undefined ? null : normalizeItem(first);
  const facts = normalized?.listing.facts;
  return {
    ...report,
    listing: {
      totalListings: page.total,
      pageSize: { requested: 1, used: page.limit },
      received: page.results.length,
      fields: fields.filter((name) => /^[A-Za-z_]{1,40}$/.test(name)),
      usable: normalized !== null,
      ignoredFields: normalized?.ignored ?? [],
      completeness: normalized?.listing.completeness ?? null,
      factsFound:
        facts === undefined
          ? null
          : {
              roles: facts.roles.length,
              seniority: facts.seniority !== 'UNKNOWN',
              experienceYears: facts.experienceYears !== null,
              education: facts.education.length,
              technologies: facts.technologies.length,
              certifications: facts.certifications.length,
              languages: facts.languages.length,
              responsibilities: facts.responsibilities.length,
              workRequirements: facts.workRequirements.length,
              adLanguage: facts.adLanguage,
            },
    },
  };
}
