import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import {
  fetchHimalayasBrowsePage,
  fetchHimalayasJobStatus,
  fetchHimalayasSearchPage,
  himalayasBrowseUrl,
  himalayasJobUrl,
  himalayasSearchUrl,
  loadHimalayasKey,
} from './himalayas.ts';

const key = 'hml_test_secret_key_1234567890';
const otherKey = 'hml_other_secret_key_0987654321';
const folders: string[] = [];

function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'jobfinder-himalayas-'));
  folders.push(folder);
  return folder;
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test('loads the optional API key privately from the environment or DATA_DIR file', async () => {
  expect(await loadHimalayasKey(undefined, {})).toEqual({ state: 'disabled' });
  expect(await loadHimalayasKey(undefined, { HIMALAYAS_API_KEY: key })).toEqual({
    state: 'enabled',
    apiKey: key,
  });

  const folder = temporaryFolder();
  expect(await loadHimalayasKey(folder, {})).toEqual({ state: 'disabled' });
  writeFileSync(join(folder, '.env.himalayas'), `HIMALAYAS_API_KEY=${key}\n`);
  expect(await loadHimalayasKey(folder, {})).toEqual({ state: 'enabled', apiKey: key });
  expect(await loadHimalayasKey(folder, { HIMALAYAS_API_KEY: otherKey })).toEqual({
    state: 'enabled',
    apiKey: otherKey,
  });

  const secret = 'not-a-valid-key-secret-marker';
  const invalid = await loadHimalayasKey(undefined, { HIMALAYAS_API_KEY: secret });
  expect(invalid).toEqual({ state: 'invalid', reason: 'invalid_key' });
  expect(JSON.stringify(invalid)).not.toContain(secret);

  const broken = temporaryFolder();
  mkdirSync(join(broken, '.env.himalayas'));
  expect(await loadHimalayasKey(broken, {})).toEqual({ state: 'invalid', reason: 'invalid_config' });
});

test('builds official endpoints without putting the key in any URL', () => {
  expect(himalayasSearchUrl(2)).toBe(
    'https://himalayas.app/jobs/api/search?country=PT&sort=recent&ai_training=hide&page=2',
  );
  expect(himalayasBrowseUrl()).toBe('https://himalayas.app/jobs/api?limit=20');
  expect(himalayasBrowseUrl('opaque-cursor')).toBe(
    'https://himalayas.app/jobs/api?limit=20&cursor=opaque-cursor',
  );
  expect(() => himalayasBrowseUrl('bad cursor')).toThrow('Himalayas invalid');
  expect(himalayasJobUrl('acme/junior-linux-engineer')).toBe(
    'https://himalayas.app/jobs/api/companies/acme/jobs/junior-linux-engineer',
  );
  expect(() => himalayasJobUrl('acme/../secret')).toThrow('Himalayas invalid');
});

test('sends the optional key only to Himalayas and honors 429 Retry-After without retrying immediately', async () => {
  const request = vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ ok: false, errors: 'Too many requests' }), {
        status: 429,
        headers: { 'retry-after': '30', 'x-ratelimit-limit': '10000' },
      }),
  );
  const signal = new AbortController().signal;
  const failure = fetchHimalayasSearchPage(1, { apiKey: key, fetchImpl: request, signal });
  await expect(failure).rejects.toMatchObject({ kind: 'rate_limited', retryAfterMs: 30000 });
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0]!;
  expect(String(url)).toMatch(/^https:\/\/himalayas\.app\/jobs\/api\/search\?/);
  expect(init).toMatchObject({
    redirect: 'error',
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + key },
  });
  expect(String(url)).not.toContain(key);
  try {
    await failure;
  } catch (error) {
    expect(String(error)).not.toContain(key);
  }
});

test('rejects an invalid key without retrying and omits Authorization when unkeyed', async () => {
  const authRequest = vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) => new Response('', { status: 401 }),
  );
  const signal = new AbortController().signal;
  const failure = fetchHimalayasSearchPage(1, { apiKey: key, fetchImpl: authRequest, signal });
  await expect(failure).rejects.toMatchObject({ kind: 'auth' });
  expect(authRequest).toHaveBeenCalledTimes(1);
  try {
    await failure;
  } catch (error) {
    expect(String(error)).not.toContain(key);
  }

  const request = vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) =>
      Response.json({ updatedAt: 0, offset: 0, limit: 20, totalCount: 0, jobs: [] }),
  );
  await fetchHimalayasBrowsePage(undefined, { fetchImpl: request, signal });
  const init = request.mock.calls[0]?.[1];
  expect(init?.headers).toEqual({ Accept: 'application/json' });
});

test('retries transient failures with bounded backoff', async () => {
  const page = { updatedAt: 0, offset: 0, limit: 20, totalCount: 0, jobs: [] };
  const request = vi
    .fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json(page))
    .mockResolvedValueOnce(new Response('', { status: 503 }));
  vi.stubGlobal('fetch', request);
  await expect(
    fetchHimalayasSearchPage(1, { apiKey: key, signal: new AbortController().signal }),
  ).resolves.toEqual(page);
  expect(request).toHaveBeenCalledTimes(2);
});

test('classifies single-job status responses as open, closed, missing or unknown', async () => {
  const signal = new AbortController().signal;
  const record = (status: number, body: unknown = '') => {
    const text = status === 200 || typeof body === 'object' ? JSON.stringify(body) : String(body);
    return new Response(text, { status });
  };

  const closedRequest = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    record(410, { ok: false, expired: true, expiryDate: 1760918400 }),
  );
  await expect(
    fetchHimalayasJobStatus('acme/junior-linux-engineer', {
      apiKey: key,
      fetchImpl: closedRequest,
      signal,
    }),
  ).resolves.toEqual({ status: 'closed', closedAt: 1760918400000 });
  expect(closedRequest.mock.calls[0]?.[0]).toBe(
    'https://himalayas.app/jobs/api/companies/acme/jobs/junior-linux-engineer',
  );

  const missingRequest = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    record(404, { ok: false, errors: 'Job not found.' }),
  );
  await expect(
    fetchHimalayasJobStatus('acme/junior-linux-engineer', { fetchImpl: missingRequest, signal }),
  ).resolves.toEqual({ status: 'not_found' });

  const openJob = { guid: 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer' };
  const openRequest = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    record(200, { job: openJob }),
  );
  await expect(
    fetchHimalayasJobStatus('acme/junior-linux-engineer', { fetchImpl: openRequest, signal }),
  ).resolves.toEqual({ status: 'open', job: openJob });

  const unavailableRequest = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    record(503),
  );
  await expect(
    fetchHimalayasJobStatus('acme/junior-linux-engineer', {
      apiKey: key,
      fetchImpl: unavailableRequest,
      signal,
    }),
  ).resolves.toEqual({ status: 'unknown' });
  expect(unavailableRequest).toHaveBeenCalledTimes(3);
});
