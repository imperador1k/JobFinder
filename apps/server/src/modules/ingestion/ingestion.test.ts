// Every test here uses a local fake server. None of them contacts the real ITJobs.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { type Database, openDatabase, writeTransaction } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { jobListings, jobs, sourceSyncs } from '../../database/schema.ts';
import { createLogger } from '../../logging.ts';
import { createItJobsClient } from '../sources/itjobs/client.ts';
import { type FakeItJobs, sendJson, startFakeItJobs, testKey } from '../sources/itjobs/fake-server.ts';
import { FACTS_VERSION, UNKNOWN_FACTS } from '../facts/facts.ts';
import { itJobsItem } from '../sources/itjobs/fixtures.ts';
import { createItJobsSource } from '../sources/itjobs/source.ts';
import type { JobSource } from '../sources/source.ts';
import { importSource, INTERRUPTED_AFTER_MS } from './import-source.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const start = new Date('2026-12-10T07:00:00.000Z');

let fake: FakeItJobs;
let folder: string;
let db: Database;
let now: Date;
let logs: string;
let stop: AbortController;

beforeEach(async () => {
  fake = await startFakeItJobs([itJobsItem()]);
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-import-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
  now = start;
  logs = '';
  stop = new AbortController();
});
afterEach(async () => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
  await fake.close();
});

const logger = createLogger('import', 'trace', { write: (line) => void (logs += line) });
const run = (source: JobSource) => importSource(source, { db, logger, signal: stop.signal, now: () => now });
function runItJobs() {
  const client = createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0, retryDelaysMs: [1] });
  return run(createItJobsSource(client, logger));
}
const listings = () => db.orm.select().from(jobListings).all();
const vacancies = () => db.orm.select().from(jobs).all();
const syncs = () => db.orm.select().from(sourceSyncs).all();

describe('saving', () => {
  test('stores fixed values only, with their units', async () => {
    expect(await runItJobs()).toEqual({ status: 'completed', error: null, created: 1, updated: 0, unchanged: 0, rejected: 0 });
    expect(listings()).toEqual([
      {
        id: 1,
        jobId: 1,
        source: 'itjobs',
        externalId: '500001',
        url: 'https://www.itjobs.pt/oferta/500001',
        completeness: 'complete',
        locations: ['LISBOA'],
        countryCode: null,
        workModel: 'hybrid',
        employmentTypes: ['full_time'],
        contracts: ['permanent'],
        salaryMin: 16800,
        salaryMax: 21000,
        salaryCurrency: 'EUR',
        salaryPeriod: 'year',
        salaryTax: 'gross',
        facts: {
          ...UNKNOWN_FACTS,
          roles: ['LINUX_ADMINISTRATION', 'TECHNICAL_SUPPORT'],
          technologies: [{ code: 'LINUX', requirement: 'MENTIONED' }],
          responsibilities: ['SYSTEM_ADMINISTRATION', 'USER_SUPPORT'],
        },
        factsVersion: FACTS_VERSION,
        publishedAt: new Date('2026-07-06T12:37:20.000Z'),
        sourceUpdatedAt: new Date('2026-12-01T09:00:00.000Z'),
        firstSeenAt: start,
        lastSeenAt: start,
      },
    ]);
  });

  test.each([
    ['without a description', undefined, 'incomplete'],
    ['with a teaser', '<p>Ver mais...</p>', 'incomplete'],
    ['with 299 characters', 'a'.repeat(299), 'incomplete'],
    ['with 300 characters', 'a'.repeat(300), 'complete'],
  ])('a listing %s is %s', async (_name, body, completeness) => {
    fake.items = [itJobsItem({ body })];
    await runItJobs();
    expect(listings()).toMatchObject([{ completeness }]);
  });

  test('the database refuses an amount without its period', async () => {
    await runItJobs();
    expect(() => db.sqlite.exec('UPDATE job_listings SET salary_period = NULL')).toThrow(/salary_has_units/);
    expect(() => db.sqlite.exec('UPDATE job_listings SET salary_min = NULL, salary_max = NULL')).toThrow(/salary_has_units/);
  });
});

describe('importing again', () => {
  test('creates no duplicates and remembers when each listing was seen', async () => {
    await runItJobs();
    now = new Date(start.getTime() + DAY_MS);
    expect(await runItJobs()).toMatchObject({ status: 'completed', created: 0, unchanged: 1 });
    expect(listings()).toMatchObject([{ firstSeenAt: start, lastSeenAt: now }]);
    expect(vacancies()).toHaveLength(1);
  });

  test('updates a listing whose facts changed', async () => {
    await runItJobs();
    const [before] = listings();
    fake.items = [itJobsItem({ title: 'Administrador Linux', slug: 'administrador-linux', salaryMin: 0, salaryMax: 0 })];
    expect(await runItJobs()).toMatchObject({ created: 0, updated: 1 });
    expect(listings()).toMatchObject([
      { id: before!.id, jobId: before!.jobId, url: before!.url, facts: { roles: ['LINUX_ADMINISTRATION'] }, salaryMin: null, salaryPeriod: null },
    ]);
  });

  test('a change only in text that gives no fixed value is no change', async () => {
    await runItJobs();
    fake.items = [itJobsItem({ title: 'Técnico de Suporte Linux (Ondina)', ref: 'outra', slug: 'outro' })];
    expect(await runItJobs()).toMatchObject({ updated: 0, unchanged: 1 });
  });

  test('keeps the facts of a complete text when a short one arrives', async () => {
    await runItJobs();
    const [before] = listings();
    fake.items = [itJobsItem({ title: 'Programador', body: '...', workModel: 1 })];
    expect(await runItJobs()).toMatchObject({ updated: 1 });
    expect(listings()).toMatchObject([{ facts: before!.facts, completeness: 'complete', workModel: 'remote' }]);
  });

  test('completes a description that was short', async () => {
    fake.items = [itJobsItem({ body: '...' })];
    await runItJobs();
    fake.items = [itJobsItem()];
    await runItJobs();
    expect(listings()).toMatchObject([{ completeness: 'complete' }]);
  });
});

test('another id is another vacancy, even with the same text', async () => {
  // Without titles, companies or texts, a repost cannot be recognised with certainty.
  fake.items = [itJobsItem(), itJobsItem({ id: 500002 })];
  await runItJobs();
  expect(listings()).toHaveLength(2);
  expect(vacancies()).toHaveLength(2);
});

describe('failures', () => {
  const many = (amount: number) => Array.from({ length: amount }, (_, index) => itJobsItem({ id: index + 1, title: `Vaga ${index + 1}` }));

  test('halfway keep what was saved, and the next import completes it', async () => {
    fake.items = many(150);
    fake.next = [() => false, (response) => sendJson(response, {}, 500), (response) => sendJson(response, {}, 500)];
    expect(await runItJobs()).toMatchObject({ status: 'failed', created: 100, error: expect.stringMatching(/^unavailable: /) });
    expect(listings()).toHaveLength(100);

    expect(await runItJobs()).toMatchObject({ status: 'completed', created: 50, unchanged: 100 });
    expect(listings()).toHaveLength(150);
    expect(syncs()).toMatchObject([
      { status: 'failed', created: 100, error: expect.stringContaining('unavailable') },
      { status: 'completed', created: 50, unchanged: 100, error: null, finishedAt: now },
    ]);
  });

  test('of the code itself are recorded without details, which go to the log', async () => {
    const broken: JobSource = {
      name: 'itjobs',
      async *fetchAll() {
        throw new Error('unexpected detail');
      },
    };
    expect(await run(broken)).toMatchObject({ status: 'failed', error: 'internal: see the log' });
    expect(logs).toContain('unexpected detail');
  });

  test('a page is saved completely or not at all', async () => {
    fake.items = many(3);
    db.sqlite.exec(`CREATE TRIGGER fail BEFORE INSERT ON job_listings WHEN NEW.external_id = '3' BEGIN SELECT RAISE(ABORT, 'no'); END`);
    expect((await runItJobs()).status).toBe('failed');
    expect([listings(), vacancies()]).toEqual([[], []]);
  });

  test('stopping is recorded and frees the source', async () => {
    fake.items = many(150);
    fake.next = [() => false, () => stop.abort()];
    expect(await runItJobs()).toMatchObject({ status: 'failed', error: 'interrupted', created: 100 });
    stop = new AbortController();
    expect((await runItJobs()).status).toBe('completed');
  });

  test('never put the key in the database or the log', async () => {
    fake.next = [(response) => sendJson(response, { error: { message: `Invalid API Key ${testKey}` } })];
    expect((await runItJobs()).error).toMatch(/^authentication: /);
    expect(JSON.stringify(syncs()) + logs).not.toContain(testKey);
  });
});

describe('two imports of the same source', () => {
  const startOther = (activeAt: Date) =>
    db.orm.insert(sourceSyncs).values({ source: 'itjobs', status: 'running', startedAt: activeAt, activeAt }).run();

  test('do not run together', async () => {
    startOther(new Date(start.getTime() - INTERRUPTED_AFTER_MS));
    expect((await runItJobs()).status).toBe('already_running');
    expect(fake.requests).toHaveLength(0);
    expect(() => startOther(start)).toThrow();
  });

  test('a crashed one does not block the source forever', async () => {
    startOther(new Date(start.getTime() - INTERRUPTED_AFTER_MS - 1));
    expect((await runItJobs()).status).toBe('completed');
    expect(syncs()).toMatchObject([{ status: 'failed', error: 'interrupted' }, { status: 'completed' }]);
  });

  test('one that was replaced saves nothing more', async () => {
    fake.next = [() => (db.sqlite.exec("UPDATE source_syncs SET status = 'failed', error = 'interrupted'"), false)];
    expect((await runItJobs()).status).toBe('failed');
    expect(listings()).toEqual([]);
    expect(syncs()).toMatchObject([{ status: 'failed', error: 'interrupted' }]);
  });
});

test('other processes can write while a page is being downloaded', async () => {
  const other = openDatabase(join(folder, 'jobfinder.db'));
  other.sqlite.pragma('busy_timeout = 0');
  let wrote = false;
  fake.next = [
    () => {
      writeTransaction(other, () => other.orm.insert(jobs).values({ createdAt: start }).run());
      wrote = true;
      return false;
    },
  ];
  try {
    expect((await runItJobs()).status).toBe('completed');
    expect(wrote).toBe(true);
  } finally {
    other.close();
  }
});

test('a replaced import cannot report success after its last page', async () => {
  const result = await run({
    name: 'itjobs',
    async *fetchAll() {
      yield { listings: [], rejected: 0 };
      db.sqlite.exec("UPDATE source_syncs SET status = 'failed', error = 'interrupted'");
    },
  });
  expect(result).toMatchObject({ status: 'failed', error: 'interrupted' });
  expect(syncs()).toMatchObject([{ status: 'failed', error: 'interrupted' }]);
});

test('cancellation while waiting for the last page prevents saving it', async () => {
  const result = await run({
    name: 'itjobs',
    async *fetchAll() {
      stop.abort();
      yield { listings: [], rejected: 1 };
    },
  });
  expect(result).toMatchObject({ status: 'failed', error: 'interrupted', rejected: 0 });
  expect(syncs()).toMatchObject([{ status: 'failed', rejected: 0 }]);
});
