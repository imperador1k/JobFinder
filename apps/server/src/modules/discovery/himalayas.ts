import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { validHimalayasId } from '@jobfinder/shared';
import { z } from 'zod';

export const HIMALAYAS_ORIGIN = 'https://himalayas.app';
export const HIMALAYAS_SEARCH_ENDPOINT = HIMALAYAS_ORIGIN + '/jobs/api/search';
export const HIMALAYAS_BROWSE_ENDPOINT = HIMALAYAS_ORIGIN + '/jobs/api';
/** The provider caches search for up to 4 hours and recommends a daily feed refresh. */
export const HIMALAYAS_REFRESH_MS = 24 * 60 * 60 * 1000;
/** Bounded request budget per refresh: 4 search pages + 2 browse pages + 8 status checks. */
export const HIMALAYAS_SEARCH_PAGES = 4;
export const HIMALAYAS_BROWSE_PAGES = 2;
export const HIMALAYAS_STATUS_CHECKS = 8;
export const HIMALAYAS_KEY_PATTERN = /^hml_[A-Za-z0-9_-]{8,200}$/;

export type HimalayasKeyState =
  | { state: 'disabled' }
  | { state: 'enabled'; apiKey: string }
  | { state: 'invalid'; reason: 'invalid_key' | 'invalid_config' };

function validateHimalayasKey(value: string | undefined): HimalayasKeyState {
  const key = value?.trim() ?? '';
  if (!key) return { state: 'disabled' };
  if (!HIMALAYAS_KEY_PATTERN.test(key)) return { state: 'invalid', reason: 'invalid_key' };
  return { state: 'enabled', apiKey: key };
}

/**
 * Optional private configuration. The environment wins; otherwise a private
 * DATA_DIR/.env.himalayas file is read. Returned states contain no key material.
 */
export async function loadHimalayasKey(
  folder?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<HimalayasKeyState> {
  const fromEnv = env.HIMALAYAS_API_KEY?.trim();
  if (fromEnv) return validateHimalayasKey(fromEnv);
  if (!folder) return { state: 'disabled' };
  let content: string;
  try {
    content = await readFile(join(folder, '.env.himalayas'), 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
      ? { state: 'disabled' }
      : { state: 'invalid', reason: 'invalid_config' };
  }
  try {
    return validateHimalayasKey(parseEnv(content).HIMALAYAS_API_KEY);
  } catch {
    return { state: 'invalid', reason: 'invalid_config' };
  }
}

export class HimalayasRequestError extends Error {
  constructor(
    readonly kind: 'auth' | 'rate_limited' | 'unavailable' | 'invalid',
    readonly retryAfterMs?: number,
  ) {
    super('Himalayas ' + kind);
    this.name = 'HimalayasRequestError';
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface HimalayasClientOptions {
  apiKey?: string;
  fetchImpl?: FetchLike;
  signal: AbortSignal;
}

const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 10000;

function retryAfterMs(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  for (const name of ['x-ratelimit-minute-reset', 'x-ratelimit-reset']) {
    const value = response.headers.get(name);
    if (!value) continue;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds > 0) return Math.max(0, seconds * 1000 - Date.now());
  }
  return undefined;
}

function headers(apiKey?: string): Record<string, string> {
  return {
    Accept: 'application/json',
    ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}),
  };
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function request(
  url: string,
  options: HimalayasClientOptions,
  acceptedStatuses: readonly number[] = [],
): Promise<Response> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await (options.fetchImpl ?? fetch)(url, {
        headers: headers(options.apiKey),
        redirect: 'error',
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(10000)]),
      });
    } catch (error) {
      if (options.signal.aborted) throw error;
      if (attempt === MAX_ATTEMPTS - 1) throw new HimalayasRequestError('unavailable');
      await wait(200 * 2 ** attempt, options.signal);
      continue;
    }
    if (response.ok || acceptedStatuses.includes(response.status)) return response;
    if (response.status === 401) throw new HimalayasRequestError('auth');
    if (response.status === 400) throw new HimalayasRequestError('invalid');
    if (response.status !== 429 && (response.status < 500 || response.status > 599)) {
      throw new HimalayasRequestError('invalid');
    }
    if (attempt === MAX_ATTEMPTS - 1) {
      throw new HimalayasRequestError(
        response.status === 429 ? 'rate_limited' : 'unavailable',
        retryAfterMs(response),
      );
    }
    const waitMs = retryAfterMs(response);
    if (waitMs !== undefined && waitMs > MAX_RETRY_WAIT_MS) {
      // Do not hold discovery open for a long shared/daily allowance reset.
      throw new HimalayasRequestError(
        response.status === 429 ? 'rate_limited' : 'unavailable',
        waitMs,
      );
    }
    const delay = waitMs !== undefined ? Math.max(200, waitMs) : 200 * 2 ** attempt;
    await wait(Math.min(MAX_RETRY_WAIT_MS, delay), options.signal);
  }
  throw new HimalayasRequestError('unavailable');
}

async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new HimalayasRequestError('invalid');
  }
}

export function himalayasSearchUrl(page: number): string {
  const url = new URL(HIMALAYAS_SEARCH_ENDPOINT);
  url.searchParams.set('country', 'PT');
  url.searchParams.set('sort', 'recent');
  url.searchParams.set('ai_training', 'hide');
  url.searchParams.set('page', String(page));
  return url.toString();
}

export function himalayasBrowseUrl(cursor?: string): string {
  if (
    cursor !== undefined &&
    (cursor.length === 0 || cursor.length > 500 || /[\s\x00-\x1f]/.test(cursor))
  ) {
    throw new HimalayasRequestError('invalid');
  }
  const url = new URL(HIMALAYAS_BROWSE_ENDPOINT);
  url.searchParams.set('limit', '20');
  if (cursor !== undefined) url.searchParams.set('cursor', cursor);
  return url.toString();
}

export async function fetchHimalayasSearchPage(
  page: number,
  options: HimalayasClientOptions,
): Promise<unknown> {
  if (!Number.isInteger(page) || page < 1 || page > 20) throw new HimalayasRequestError('invalid');
  return responseJson(await request(himalayasSearchUrl(page), options));
}

export async function fetchHimalayasBrowsePage(
  cursor: string | undefined,
  options: HimalayasClientOptions,
): Promise<unknown> {
  return responseJson(await request(himalayasBrowseUrl(cursor), options));
}

export type HimalayasJobStatus =
  | { status: 'open'; job: unknown }
  | { status: 'closed'; closedAt?: number }
  | { status: 'not_found' }
  | { status: 'unknown' };

export function himalayasJobUrl(id: string): string {
  if (!validHimalayasId(id)) throw new HimalayasRequestError('invalid');
  const [company, slug] = id.split('/');
  return (
    HIMALAYAS_ORIGIN +
    '/jobs/api/companies/' +
    encodeURIComponent(company!) +
    '/jobs/' +
    encodeURIComponent(slug!)
  );
}

/** Checks one stored job. Individual status failures never fail the whole feed refresh. */
export async function fetchHimalayasJobStatus(
  id: string,
  options: HimalayasClientOptions,
): Promise<HimalayasJobStatus> {
  let response: Response;
  try {
    response = await request(himalayasJobUrl(id), options, [404, 410]);
  } catch (error) {
    if (options.signal.aborted) throw error;
    return { status: 'unknown' };
  }
  if (response.status === 404) return { status: 'not_found' };
  if (response.status === 410) {
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { status: 'closed' };
    }
    const parsed = z
      .object({ expiryDate: z.int().positive().max(4102444800).optional() })
      .safeParse(data);
    const seconds = parsed.success ? parsed.data.expiryDate : undefined;
    return seconds ? { status: 'closed', closedAt: seconds * 1000 } : { status: 'closed' };
  }
  if (!response.ok) return { status: 'unknown' };
  try {
    const parsed = z.object({ job: z.unknown() }).safeParse(await response.json());
    return parsed.success ? { status: 'open', job: parsed.data.job } : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}
