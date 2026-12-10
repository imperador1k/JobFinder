import type { Logger } from 'pino';
import { type JobSource, type ListingBatch, SourceError } from '../source.ts';
import type { ItJobsClient } from './client.ts';
import { normalizeItem } from './normalize.ts';

/** The maximum is not documented. If ITJobs uses a smaller size, the size in its answer is followed. */
const PAGE_SIZE = 100;

/**
 * Always reads every page. The order of the list is not documented, so stopping at the first known
 * listing could miss others. It also means that days offline leave no gap.
 */
export function createItJobsSource(client: ItJobsClient, logger: Logger): JobSource {
  return {
    name: 'itjobs',
    async *fetchAll(signal): AsyncGenerator<ListingBatch> {
      const seen = new Set<string>();
      let withoutId = 0;
      let smallestTotal = Number.POSITIVE_INFINITY;

      for (let page = 1; ; page++) {
        const { total, limit, results } = await client.listJobs(page, PAGE_SIZE, signal);
        smallestTotal = Math.min(smallestTotal, total);
        const batch: ListingBatch = { listings: [], rejected: 0 };
        const ignoredFields: Record<string, number> = {};
        const before = seen.size + withoutId;

        for (const result of results) {
          const id = readId(result);
          // New listings push others to the next page, so some appear twice.
          if (id !== null && seen.has(id)) continue;
          if (id === null) withoutId++;
          else seen.add(id);

          const item = normalizeItem(result);
          if (item === null) {
            batch.rejected++;
            logger.warn({ source: 'itjobs', page, externalId: id }, 'Listing that could not be used');
            continue;
          }
          batch.listings.push(item.listing);
          for (const field of item.ignored) ignoredFields[field] = (ignoredFields[field] ?? 0) + 1;
        }
        // Many of these mean that ITJobs changed its format.
        if (Object.keys(ignoredFields).length > 0) {
          logger.warn({ source: 'itjobs', page, ignoredFields }, 'Some fields could not be understood');
        }
        if (results.length > 0 && seen.size + withoutId === before) {
          throw new SourceError('incomplete', `ITJobs repeated the same listings on page ${page}`);
        }
        yield batch;

        if (results.length === 0 || page * limit >= total) break;
      }

      // The total can change while reading, so only fewer than its smallest value is a problem.
      if (seen.size + withoutId < smallestTotal) {
        throw new SourceError('incomplete', `ITJobs announced ${smallestTotal} listings but sent ${seen.size + withoutId}`);
      }
    },
  };
}

/** Only an id made of digits counts. Any other text in its place is never repeated, not even in the log. */
function readId(result: unknown): string | null {
  const id = typeof result === 'object' && result !== null && 'id' in result ? result.id : null;
  const text = typeof id === 'number' || typeof id === 'string' ? String(id).trim() : '';
  return /^\d{1,15}$/.test(text) ? text : null;
}
