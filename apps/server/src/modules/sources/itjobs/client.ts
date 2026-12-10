import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import { SourceError } from '../source.ts';
import { REAL_LISTINGS_PAUSED } from './permission.ts';

export const ITJOBS_API_URL = 'https://api.itjobs.pt';

export interface ItJobsClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Time between the start of two requests. No limit is documented, so this one is ours. */
  intervalMs?: number;
  /** For one attempt, including reading the answer. */
  timeoutMs?: number;
  /** One more attempt after each of these waits. */
  retryDelaysMs?: number[];
  /** A longer wait requested by the server ends the import instead. */
  maxRetryAfterMs?: number;
}

const count = z.union([z.int().min(0), z.string().regex(/^\d{1,9}$/).transform(Number)]);
const pageSchema = z.object({
  total: count,
  page: count,
  limit: count.refine((value) => value > 0),
  results: z.array(z.unknown()),
});
export type ItJobsPage = z.infer<typeof pageSchema>;

const locationsSchema = z.object({ results: z.array(z.object({ name: z.string() })) });
export type ItJobsLocations = z.infer<typeof locationsSchema>;

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

/** The errors seen on the real service. Their text is never repeated: messages use fixed text only. */
const KEY_ERRORS = new Map([
  ['api key required.', 'no key was sent'],
  ['invalid api key', 'the key is not valid'],
]);

export interface ItJobsClient {
  /** Lists contain the text of each job, which is read in memory only. */
  listJobs(page: number, limit: number, signal: AbortSignal): Promise<ItJobsPage>;
  /** Districts and regions only: no job data. It still needs the key, so it also checks the key. */
  listLocations(signal: AbortSignal): Promise<ItJobsLocations>;
}

/** A failure that may pass by itself. */
class Transient extends Error {
  readonly kind: 'rate_limited' | 'unavailable';
  readonly retryAfterMs: number | null;

  constructor(kind: 'rate_limited' | 'unavailable', message: string, retryAfterMs: number | null, cause?: unknown) {
    super(message, { cause });
    this.kind = kind;
    this.retryAfterMs = retryAfterMs;
  }
}

export function createItJobsClient(options: ItJobsClientOptions): ItJobsClient {
  const {
    apiKey,
    baseUrl = ITJOBS_API_URL,
    intervalMs = 1_000,
    timeoutMs = 30_000,
    retryDelaysMs = [2_000, 10_000, 30_000],
    maxRetryAfterMs = 120_000,
  } = options;
  let nextRequestAt = 0;
  const address = new URL(baseUrl);
  // Only a server on this computer, such as the imitation in the tests, may be reached without encryption.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
  if (address.protocol !== 'https:' && !local) throw new Error('The ITJobs address must start with https://');

  async function call(path: string, parameters: Record<string, string>, signal: AbortSignal): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      await wait(Math.max(0, nextRequestAt - performance.now()), undefined, { signal });
      nextRequestAt = performance.now() + intervalMs;
      try {
        return await attemptCall(path, parameters, signal);
      } catch (error) {
        if (!(error instanceof Transient)) throw error;
        const delay = retryDelaysMs[attempt];
        if (delay === undefined || (error.retryAfterMs ?? 0) > maxRetryAfterMs) {
          throw new SourceError(error.kind, `${error.message} (attempts: ${attempt + 1})`, { cause: error.cause });
        }
        await wait(Math.max(delay, error.retryAfterMs ?? 0), undefined, { signal });
      }
    }
  }

  async function attemptCall(path: string, parameters: Record<string, string>, signal: AbortSignal): Promise<unknown> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${baseUrl}/${path}.json`, {
        // As in every documented example. It also keeps the key out of addresses, which end up in logs.
        method: 'POST',
        body: new URLSearchParams({ api_key: apiKey, ...parameters }),
        // Following a redirect could send the key to another server.
        redirect: 'manual',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      text = await response.text();
    } catch (error) {
      signal.throwIfAborted();
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new Transient('unavailable', timedOut ? 'ITJobs took too long to answer' : 'ITJobs could not be reached', null, error);
    }

    const { status } = response;
    if (status === 429) {
      throw new Transient('rate_limited', 'ITJobs asked for fewer requests', readRetryAfter(response.headers.get('retry-after')));
    }
    if (status >= 500) {
      throw new Transient('unavailable', `ITJobs failed with status ${status}`, readRetryAfter(response.headers.get('retry-after')));
    }

    const body = parseJson(text);
    // ITJobs reports its own errors with status 200, so the body decides.
    const failure = errorSchema.safeParse(body);
    const reason = failure.success ? failure.data.error.message.trim().toLowerCase() : null;
    if (status === 401 || status === 403 || (reason !== null && /\bapi key\b/.test(reason))) {
      const known = reason === null ? undefined : KEY_ERRORS.get(reason);
      const detail = known ?? (reason === null ? `status ${status}` : 'reason not recognised');
      throw new SourceError('authentication', `ITJobs did not accept the key in ITJOBS_API_KEY: ${detail}`);
    }
    if (reason !== null) throw new SourceError('refused', 'ITJobs refused the request');
    if (status !== 200) throw new SourceError('refused', `ITJobs refused the request with status ${status}`);
    if (body === undefined) throw new SourceError('invalid_response', 'ITJobs did not answer with JSON');
    return body;
  }

  return {
    async listJobs(page, limit, signal) {
      // Also here, so that no future caller can read real listings while they are paused. Any other spelling
      // of the address could reach the real service, so only a server on this computer is allowed.
      if (REAL_LISTINGS_PAUSED && !local) throw new SourceError('refused', 'Real ITJobs listings are paused');
      const result = pageSchema.safeParse(await call('job/list', { page: String(page), limit: String(limit) }, signal));
      if (!result.success) {
        const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.') || 'the whole answer'))];
        throw new SourceError('invalid_response', `ITJobs sent a list in an unexpected format: ${fields.join(', ')}`);
      }
      if (result.data.page !== page) {
        throw new SourceError('invalid_response', `ITJobs sent page ${result.data.page} instead of page ${page}`);
      }
      return result.data;
    },
    async listLocations(signal) {
      const result = locationsSchema.safeParse(await call('location/list', {}, signal));
      if (!result.success) throw new SourceError('invalid_response', 'ITJobs sent the places in an unexpected format');
      return result.data;
    },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Seconds or a date. */
function readRetryAfter(value: string | null): number | null {
  if (value === null) return null;
  const milliseconds = /^\d+$/.test(value.trim()) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return Number.isNaN(milliseconds) ? null : Math.max(0, milliseconds);
}
