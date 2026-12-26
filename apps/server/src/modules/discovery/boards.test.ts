import { afterEach, expect, test, vi } from 'vitest';
import { fetchBoard } from './boards.ts';

afterEach(() => vi.unstubAllGlobals());
const row = {
  id: '123',
  name: 'Junior Backend Developer',
  releasedDate: '2026-01-01T10:00:00Z',
  location: { country: 'pt' },
};
const run = () => fetchBoard('AlterSolutions', new AbortController().signal);
test('counts discarded rows for pagination and deduplicates results', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ offset: 0, totalFound: 4, content: [row, { ...row, name: 'Chef' }] }))
    .mockResolvedValueOnce(Response.json({ offset: 2, totalFound: 4, content: [row, { ...row, id: '456' }] }));
  vi.stubGlobal('fetch', request);
  expect((await run()).map((r) => r.id)).toEqual(['123', '456']);
  expect(request.mock.calls[1]?.[0]).toContain('&offset=2');
});
test.each([
  { offset: 0, totalFound: 4, content: [] },
  { offset: 2, totalFound: 3, content: [row] },
])('rejects invalid page sequence', async (data) => {
  vi.stubGlobal('fetch', async () => Response.json(data));
  await expect(run()).rejects.toThrow('Invalid page sequence');
});
test('caps runaway requests', async () => {
  let calls = 0;
  vi.stubGlobal('fetch', async () => Response.json({ offset: calls++, totalFound: 10000, content: [row] }));
  await expect(run()).rejects.toThrow('page limit');
  expect(calls).toBe(10);
});
test('retains a vacancy with an empty employment object as unknown', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ offset: 0, totalFound: 1, content: [{ ...row, typeOfEmployment: {} }] }),
  );
  expect((await run())[0]?.details.workload).toBe('unknown');
});
test('retries bounded transient provider failures', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 429 }))
    .mockResolvedValueOnce(Response.json({ offset: 0, totalFound: 1, content: [row] }));
  vi.stubGlobal('fetch', request);
  expect((await run())[0]?.id).toBe('123');
  expect(request).toHaveBeenCalledTimes(2);
});
test('uses the official Talkdesk Greenhouse and EverAI Ashby endpoints', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ jobs: [] }))
    .mockResolvedValueOnce(
      Response.json({
        jobs: [{
          id: '1033b784-bec6-4c5c-95c8-93154e9963c0',
          title: 'Junior Linux Support Engineer',
          location: 'Remote - Europe',
          employmentType: 'Full time',
          publishedAt: '2026-10-05T22:42:06+00:00',
        }],
      }),
    );
  vi.stubGlobal('fetch', request);
  expect(await fetchBoard('Talkdesk', new AbortController().signal)).toEqual([]);
  expect(request.mock.calls[0]?.[0]).toBe(
    'https://boards-api.greenhouse.io/v1/boards/talkdesk2/jobs',
  );
  const [everai] = await fetchBoard('EverAI', new AbortController().signal);
  expect(request.mock.calls[1]?.[0]).toBe(
    'https://api.ashbyhq.com/posting-api/job-board/everai?includeCompensation=false',
  );
  expect(everai?.id).toBe('1033b784-bec6-4c5c-95c8-93154e9963c0');
});

test('uses Remotive public job API without authentication', async () => {
  const request = vi.fn(async (_input: string | URL | Request) =>
    Response.json({
      jobs: [{
        id: 901,
        url: 'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901',
        title: 'Junior Linux Engineer',
        candidate_required_location: 'Portugal',
        job_type: 'full_time',
      }],
    }),
  );
  vi.stubGlobal('fetch', request);
  const jobs = await fetchBoard('Remotive', new AbortController().signal);
  expect(request.mock.calls[0]?.[0]).toBe('https://remotive.com/api/remote-jobs?limit=100');
  expect(jobs[0]?.source).toBe('Remotive');
  expect(jobs[0]?.details.portugal).toBe('yes');
});

const himalayasNow = Date.parse('2026-12-10T08:00:00Z');
const himalayasKey = 'hml_test_board_secret_1234567890';
function himalayasJob(slug: string, overrides: Record<string, unknown> = {}) {
  return {
    title: 'Junior Linux Engineer',
    companySlug: 'acme',
    employmentType: 'Full Time',
    seniority: ['Entry-level'],
    locationRestrictions: [],
    pubDate: Math.floor(Date.parse('2026-12-01T00:00:00Z') / 1000),
    expiryDate: Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000),
    applicationLink: `https://himalayas.app/companies/acme/jobs/${slug}?utm_source=api`,
    guid: `https://himalayas.app/companies/acme/jobs/${slug}`,
    ...overrides,
  };
}
function himalayasPage(jobs: unknown[], extra: Record<string, unknown> = {}) {
  return Response.json({
    updatedAt: 1764547200,
    offset: 0,
    limit: 20,
    totalCount: jobs.length,
    jobs,
    ...extra,
  });
}

test('reads Himalayas official search and browse endpoints, paginates safely and deduplicates by guid', async () => {
  const job = himalayasJob('junior-linux-engineer');
  const request = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/jobs/api/search') {
      return url.searchParams.get('page') === '1' ? himalayasPage([job, job]) : himalayasPage([]);
    }
    if (url.pathname === '/jobs/api') return himalayasPage([]);
    throw new Error('unexpected endpoint');
  });
  vi.stubGlobal('fetch', request);
  const leads = await fetchBoard('Himalayas', new AbortController().signal, { now: himalayasNow });
  expect(leads.map((lead) => lead.id)).toEqual(['acme/junior-linux-engineer']);
  expect(leads[0]?.applicationUrl).toBe(
    'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api',
  );
  expect(request).toHaveBeenCalledTimes(3);
  const calls = request.mock.calls.map(([input, init]) => ({ url: String(input), init: init ?? {} }));
  expect(calls.map((call) => call.url)).toEqual([
    'https://himalayas.app/jobs/api/search?country=PT&sort=recent&ai_training=hide&page=1',
    'https://himalayas.app/jobs/api/search?country=PT&sort=recent&ai_training=hide&page=2',
    'https://himalayas.app/jobs/api?limit=20',
  ]);
  for (const call of calls) {
    expect(call.init).toMatchObject({ redirect: 'error' });
    expect((call.init.headers as Record<string, string>).Accept).toBe('application/json');
    expect((call.init.headers as Record<string, string>).Authorization).toBeUndefined();
  }
});

test('Himalayas single-job status closes expired or missing tracked jobs and never leaks the key', async () => {
  const closedAtSeconds = Math.floor(Date.parse('2026-12-05T00:00:00Z') / 1000);
  const openJob = himalayasJob('open-role');
  const request = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/jobs/api/search' || url.pathname === '/jobs/api') return himalayasPage([]);
    if (url.pathname === '/jobs/api/companies/acme/jobs/closed-role')
      return new Response(JSON.stringify({ ok: false, expired: true, expiryDate: closedAtSeconds }), {
        status: 410,
      });
    if (url.pathname === '/jobs/api/companies/acme/jobs/missing-role')
      return new Response(JSON.stringify({ ok: false, errors: 'Job not found.' }), { status: 404 });
    if (url.pathname === '/jobs/api/companies/acme/jobs/open-role')
      return Response.json({ job: openJob });
    return new Response('', { status: 503 });
  });
  vi.stubGlobal('fetch', request);
  const leads = await fetchBoard('Himalayas', new AbortController().signal, {
    now: himalayasNow,
    himalayasApiKey: himalayasKey,
    trackedHimalayas: [
      { id: 'acme/closed-role' },
      { id: 'acme/missing-role' },
      { id: 'acme/open-role' },
      { id: 'acme/unavailable-role' },
    ],
  });
  const byId = new Map(leads.map((lead) => [lead.id, lead]));
  expect(byId.get('acme/closed-role')).toMatchObject({
    closed: true,
    closedAt: closedAtSeconds * 1000,
  });
  expect(byId.get('acme/missing-role')).toMatchObject({ closed: true, closedAt: null });
  expect(byId.get('acme/open-role')).toMatchObject({
    source: 'Himalayas',
    applicationUrl: openJob.applicationLink,
  });
  expect(byId.has('acme/unavailable-role')).toBe(false);
  for (const [input, init] of request.mock.calls) {
    expect(String(input).startsWith('https://himalayas.app/')).toBe(true);
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ' + himalayasKey);
  }
  expect(JSON.stringify(leads)).not.toContain(himalayasKey);
});

test('Himalayas stops safely on invalid keys and long rate-limit windows without leaking secrets', async () => {
  const request = vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) => new Response('', { status: 401 }),
  );
  vi.stubGlobal('fetch', request);
  const run = () =>
    fetchBoard('Himalayas', new AbortController().signal, {
      now: himalayasNow,
      himalayasApiKey: himalayasKey,
    });
  await expect(run()).rejects.toThrow('Himalayas auth');
  expect(request).toHaveBeenCalledTimes(1);
  request.mockReset();
  request.mockResolvedValue(
    new Response('', { status: 429, headers: { 'retry-after': '60' } }),
  );
  const failure = run();
  await expect(failure).rejects.toThrow('Himalayas rate_limited');
  expect(request).toHaveBeenCalledTimes(1);
  try {
    await failure;
  } catch (error) {
    expect(String(error)).not.toContain(himalayasKey);
  }
});
