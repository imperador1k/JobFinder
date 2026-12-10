// Every test here uses a local fake server. None of them contacts the real ITJobs.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createLogger } from '../../../logging.ts';
import { SourceError } from '../source.ts';
import { createItJobsClient, type ItJobsClientOptions } from './client.ts';
import { type FakeItJobs, type Interception, sendJson, startFakeItJobs, testKey } from './fake-server.ts';
import { itJobsItem } from './fixtures.ts';

let fake: FakeItJobs;
beforeEach(async () => {
  fake = await startFakeItJobs([itJobsItem()]);
});
afterEach(() => fake.close());

const { signal } = new AbortController();
const client = (options: Partial<ItJobsClientOptions> = {}) =>
  createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0, retryDelaysMs: [1, 1, 1], ...options });
const list = (options?: Partial<ItJobsClientOptions>) => client(options).listJobs(1, 50, signal);

async function failure(work: Promise<unknown>): Promise<SourceError> {
  const error = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SourceError);
  return error as SourceError;
}
const status = (code: number, headers: Record<string, string> = {}): Interception => (response) => {
  response.writeHead(code, headers).end('<html>');
};

describe('requests', () => {
  test('send the key in the body, never in the address', async () => {
    expect(await list()).toMatchObject({ total: 1, page: 1, limit: 50, results: [{ id: 500001 }] });
    expect(fake.requests).toMatchObject([
      {
        method: 'POST',
        url: '/job/list.json',
        headers: { 'content-type': expect.stringContaining('application/x-www-form-urlencoded') },
        parameters: { api_key: testKey, page: '1', limit: '50' },
      },
    ]);
  });

  test('can ask for the places, which have no job data', async () => {
    expect((await client().listLocations(signal)).results).toHaveLength(21);
    expect(fake.requests).toMatchObject([{ method: 'POST', url: '/location/list.json', parameters: { api_key: testKey } }]);
  });

  test('never repeat what ITJobs wrote in an error', async () => {
    fake.next = [(response) => sendJson(response, { error: { message: 'Ondina Vasconcelos' } })];
    expect(await failure(list())).toMatchObject({ kind: 'refused', message: 'ITJobs refused the request' });
  });

  test('keep their distance from each other', async () => {
    const slow = client({ intervalMs: 150 });
    for (const page of [1, 2, 3]) await slow.listJobs(page, 50, signal);
    const times = fake.requests.map(({ at }) => at);
    // The server sees them a little later than they were sent, hence the margin.
    expect(times[1]! - times[0]!).toBeGreaterThan(100);
    expect(times[2]! - times[1]!).toBeGreaterThan(100);
  });
});

describe('authentication', () => {
  test.each([
    ['wrong', 'the key is not valid'],
    ['', 'no key was sent'],
  ])('a key like %j is reported once, without trying again', async (apiKey, reason) => {
    const error = await failure(list({ apiKey }));
    expect(error.kind).toBe('authentication');
    expect(error.message).toContain(reason);
    expect(error.message).toContain('ITJOBS_API_KEY');
    expect(fake.requests).toHaveLength(1);
  });

  test.each([401, 403])('status %i means the same', async (code) => {
    fake.next = [status(code)];
    expect((await failure(list())).kind).toBe('authentication');
    expect(fake.requests).toHaveLength(1);
  });

  test('an unknown reason about the key is not repeated', async () => {
    fake.next = [(response) => sendJson(response, { error: { message: 'API key of Ondina blocked' } })];
    expect(await failure(list())).toMatchObject({ kind: 'authentication', message: expect.stringContaining('reason not recognised') });
  });

  test('the key is not sent to another server', async () => {
    const other = await startFakeItJobs();
    try {
      fake.next = [status(307, { location: `${other.baseUrl}/job/list.json` })];
      expect((await failure(list())).kind).toBe('refused');
      expect(other.requests).toHaveLength(0);
    } finally {
      await other.close();
    }
  });

  test.each<[string, () => void]>([
    ['an error that repeats it', () => (fake.next = [(response) => sendJson(response, { error: { message: `Bad value ${testKey}` } })])],
    ['a broken connection', () => (fake.next = Array(4).fill((response: Parameters<Interception>[0]) => response.destroy()))],
    ['a rate limit', () => (fake.next = Array(4).fill(status(429)))],
  ])('the key stays out of messages and logs after %s', async (_name, prepare) => {
    prepare();
    const error = await failure(list());
    let logs = '';
    createLogger('import', 'trace', { write: (line) => void (logs += line) }).error({ err: error }, 'Failed');
    expect(logs).toContain('SourceError');
    expect(logs + error.message).not.toContain(testKey);
  });
});

describe('failures that may pass', () => {
  const dropped: Interception = (response) => void response.destroy();

  test.each([
    ['status 429', status(429)],
    ['status 500', status(500)],
    ['status 503', status(503)],
    ['a broken connection', dropped],
  ])('%s is tried again', async (_name, interception) => {
    fake.next = [interception, interception];
    expect((await list()).total).toBe(1);
    expect(fake.requests).toHaveLength(3);
  });

  test.each([
    ['rate_limited', status(429)],
    ['unavailable', status(502)],
    ['unavailable', dropped],
  ])('ends as %s when it does not pass', async (kind, interception) => {
    fake.next = Array(10).fill(interception);
    const error = await failure(list());
    expect(error.kind).toBe(kind);
    expect(error.message).toContain('attempts: 4');
    expect(fake.requests).toHaveLength(4);
  });

  test('a server that nobody answers for is unavailable', async () => {
    const { baseUrl } = fake;
    await fake.close();
    const error = await failure(list({ baseUrl }));
    fake = await startFakeItJobs();
    expect(error).toMatchObject({ kind: 'unavailable', cause: { cause: { code: 'ECONNREFUSED' } } });
  });

  test.each([
    ['seconds', () => '1'],
    ['a date', () => new Date(Date.now() + 2_000).toUTCString()],
  ])('waits as long as Retry-After asks, in %s', async (_name, value) => {
    fake.next = [status(429, { 'retry-after': value() })];
    await list();
    // A date has no milliseconds, so two seconds ahead can mean just over one.
    expect(fake.requests[1]!.at - fake.requests[0]!.at).toBeGreaterThan(900);
  });

  test('does not wait for hours', async () => {
    fake.next = [status(429, { 'retry-after': '86400' })];
    expect((await failure(list())).kind).toBe('rate_limited');
    expect(fake.requests).toHaveLength(1);
  });

  test.each<[string, Interception]>([
    ['never answers', () => undefined],
    ['stops in the middle of an answer', (response) => void response.writeHead(200).write('{"total":')],
  ])('a server that %s is given up on', async (_name, interception) => {
    fake.next = [interception, interception];
    const error = await failure(list({ timeoutMs: 100, retryDelaysMs: [1] }));
    expect(error).toMatchObject({ kind: 'unavailable', message: expect.stringContaining('too long') });
    expect(fake.requests).toHaveLength(2);
  });
});

describe('answers that cannot be used', () => {
  test.each<[string, Interception]>([
    ['not JSON', (response) => void response.end('<html>Maintenance</html>')],
    ['empty', (response) => void response.end()],
    ['a list', (response) => sendJson(response, [])],
    ['without results', (response) => sendJson(response, { total: 1, page: 1, limit: 50 })],
    ['with a negative total', (response) => sendJson(response, { total: -1, page: 1, limit: 50, results: [] })],
    ['with no page size', (response) => sendJson(response, { total: 1, page: 1, limit: 0, results: [] })],
    ['for another page', (response) => sendJson(response, { total: 1, page: 2, limit: 50, results: [] })],
  ])('%s: reported once, without trying again', async (_name, interception) => {
    fake.next = [interception];
    expect((await failure(list())).kind).toBe('invalid_response');
    expect(fake.requests).toHaveLength(1);
  });

  test('numbers sent as text are accepted', async () => {
    fake.next = [(response) => sendJson(response, { total: '7', page: '1', limit: '50', results: [] })];
    expect(await list()).toEqual({ total: 7, page: 1, limit: 50, results: [] });
  });
});

test.each<[string, Interception, Partial<ItJobsClientOptions>]>([
  ['an answer', () => undefined, {}],
  ['the next attempt', status(503), { retryDelaysMs: [60_000] }],
])('stops at once while waiting for %s', async (_name, interception, options) => {
  const stop = new AbortController();
  fake.next = [interception];
  const work = client(options).listJobs(1, 50, stop.signal);
  const before = performance.now();
  setTimeout(() => stop.abort(), 100);
  await expect(work).rejects.toMatchObject({ name: 'AbortError' });
  expect(performance.now() - before).toBeLessThan(2_000);
  expect(fake.requests).toHaveLength(1);
});

test.each([undefined, 'https://api.itjobs.pt/', 'https://API.itjobs.pt', 'https://api.itjobs.pt:443', 'https://api.itjobs.pt./v2', 'https://example.org'])('while real listings are paused, the client itself refuses to ask %s for them', async (baseUrl) => {
  const request = vi.spyOn(globalThis, 'fetch');
  try {
    const client = createItJobsClient({ apiKey: testKey, intervalMs: 0, ...(baseUrl === undefined ? {} : { baseUrl }) });
    await expect(client.listJobs(1, 1, new AbortController().signal)).rejects.toMatchObject({ kind: 'refused', message: 'Real ITJobs listings are paused' });
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

test.each(['http://api.itjobs.pt', 'http://example.org:8080'])('refuses %s, which would send the key unencrypted', (baseUrl) => {
  expect(() => createItJobsClient({ apiKey: testKey, baseUrl })).toThrow('must start with https://');
});

test('the places can still be asked for while listings are paused', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ results: [{ name: 'Lisboa' }] }));
  try {
    const client = createItJobsClient({ apiKey: testKey, baseUrl: 'https://api.itjobs.pt/', intervalMs: 0 });
    expect(await client.listLocations(new AbortController().signal)).toEqual({ results: [{ name: 'Lisboa' }] });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    request.mockRestore();
  }
});
