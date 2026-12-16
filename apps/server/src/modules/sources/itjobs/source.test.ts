// Every test here uses a local fake server. None of them contacts the real ITJobs.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createLogger } from '../../../logging.ts';
import { createItJobsClient } from './client.ts';
import { type FakeItJobs, sendJson, startFakeItJobs, testKey } from './fake-server.ts';
import { itJobsItem } from './fixtures.ts';
import { createItJobsSource } from './source.ts';

const items = (first: number, amount: number) => Array.from({ length: amount }, (_, index) => itJobsItem({ id: first + index }));

let fake: FakeItJobs;
let logs: string;
beforeEach(async () => {
  fake = await startFakeItJobs();
  logs = '';
});
afterEach(() => fake.close());

async function fetchAll() {
  const client = createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0, retryDelaysMs: [1] });
  const source = createItJobsSource(client, createLogger('import', 'info', { write: (line) => void (logs += line) }));
  const ids: string[] = [];
  let rejected = 0;
  let error: unknown;
  try {
    for await (const batch of source.fetchAll(new AbortController().signal)) {
      ids.push(...batch.listings.map(({ externalId }) => externalId));
      rejected += batch.rejected;
    }
  } catch (reason) {
    error = reason;
  }
  return { ids, rejected, error, pages: fake.requests.map(({ parameters }) => Number(parameters.page)) };
}

test.each([
  [0, [1]],
  [99, [1]],
  [100, [1]],
  [101, [1, 2]],
  [250, [1, 2, 3]],
])('reads %i listings from pages %j', async (amount, pages) => {
  fake.items = items(1, amount);
  const result = await fetchAll();
  expect(result).toMatchObject({ error: undefined, rejected: 0, pages });
  expect(new Set(result.ids).size).toBe(amount);
});

test('follows the page size that the server really uses', async () => {
  fake.items = items(1, 45);
  fake.maxLimit = 20;
  expect(await fetchAll()).toMatchObject({ error: undefined, pages: [1, 2, 3], ids: { length: 45 } });
});

test('a listing published while reading causes no duplicate and no error', async () => {
  fake.items = items(1, 150);
  fake.next = [() => false, () => (fake.items.unshift(itJobsItem({ id: 9000 })), false)];
  const { ids, error } = await fetchAll();
  expect(error).toBeUndefined();
  expect(ids).toHaveLength(150);
  expect(new Set(ids).size).toBe(150);
});

test('one unusable item does not lose the others', async () => {
  fake.items = [...items(1, 2), { id: 3 }, 'nonsense', itJobsItem({ id: 4, workModel: 9 })];
  expect(await fetchAll()).toMatchObject({ ids: ['1', '2', '4'], rejected: 2, error: undefined });
  expect(logs).toContain('"externalId":"3"');
  expect(logs).toContain('"ignoredFields":{"workModel":1}');
});

test.each([
  ['ends too early', { total: 300, page: 2, limit: 100, results: [] }, 'announced 250 listings but sent 100'],
  ['repeats a page', { total: 250, page: 2, limit: 100, results: items(1, 100) }, 'repeated the same listings on page 2'],
])('says so when the list %s, after delivering what it had', async (_name, answer, message) => {
  fake.items = items(1, 250);
  fake.next = [() => false, (response) => sendJson(response, answer)];
  const { ids, error } = await fetchAll();
  expect(ids).toHaveLength(100);
  expect(error).toMatchObject({ kind: 'incomplete', message: expect.stringContaining(message) });
});

test('a rejected item does not hide a later usable copy of the same listing', async () => {
  fake.maxLimit = 1;
  fake.items = [{ id: 7 }, itJobsItem({ id: 8 })];
  // A new listing shifts the corrected copy of 7 to page two.
  fake.next = [() => false, () => {
    fake.items = items(6, 3);
    return false;
  }];
  expect(await fetchAll()).toEqual({ ids: ['7', '8'], rejected: 1, error: undefined, pages: [1, 2, 3] });
});

test('counts distinct listings by the same numeric id used for storage', async () => {
  fake.items = [itJobsItem({ id: '007' }), itJobsItem({ id: 7 })];
  const { ids, error } = await fetchAll();
  expect(ids).toEqual(['7']);
  expect(error).toMatchObject({ kind: 'incomplete' });
});
