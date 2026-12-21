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
