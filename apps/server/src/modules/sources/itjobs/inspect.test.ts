// Uses a local fake server. `npm run itjobs:check` is what contacts the real ITJobs.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createItJobsClient } from './client.ts';
import { type FakeItJobs, startFakeItJobs, testKey } from './fake-server.ts';
import { itJobsItem } from './fixtures.ts';
import { inspectItJobs } from './inspect.ts';

let fake: FakeItJobs;
beforeEach(async () => {
  fake = await startFakeItJobs([
    itJobsItem({ title: 'Técnico de Suporte Linux — Ondina Vasconcelos', body: '<p>Fala com Brízida Quaresma.</p>', surprise: 'Ondina' }),
    itJobsItem({ id: 2 }),
  ]);
});
afterEach(() => fake.close());

const inspect = (readListing: boolean) =>
  inspectItJobs(createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0 }), new AbortController().signal, { readListing });

test('while listings are paused, checks the key with the places alone', async () => {
  fake.locations.push({ id: 99, name: 'Lua' }, { id: 100, name: 'x'.repeat(41) });
  expect(await inspect(false)).toEqual({
    keyAccepted: true,
    places: { received: 23, recognised: 21, unrecognised: 2 },
    listing: 'not requested: real listings are paused',
  });
  expect(fake.requests.map(({ url }) => url)).toEqual(['/location/list.json']);
});

test('otherwise reads one listing and reports counts and codes only', async () => {
  const report = await inspect(true);
  expect(report.listing).toEqual({
    totalListings: 2,
    pageSize: { requested: 1, used: 1 },
    received: 1,
    fields: expect.arrayContaining(['body', 'id', 'surprise', 'title']),
    usable: true,
    ignoredFields: [],
    completeness: 'incomplete',
    factsFound: expect.objectContaining({ roles: 2, technologies: 0 }),
  });
  expect(fake.requests.map(({ url, parameters }) => [url, parameters.limit])).toEqual([
    ['/location/list.json', undefined],
    ['/job/list.json', '1'],
  ]);
  expect(JSON.stringify(report)).not.toMatch(/Ondina|Brízida|Suporte|Exemplo|never-log/);
});

test('a wrong key fails before any listing is requested', async () => {
  const client = createItJobsClient({ apiKey: 'wrong', baseUrl: fake.baseUrl, intervalMs: 0 });
  await expect(inspectItJobs(client, new AbortController().signal, { readListing: true })).rejects.toMatchObject({ kind: 'authentication' });
  expect(fake.requests).toHaveLength(1);
});
