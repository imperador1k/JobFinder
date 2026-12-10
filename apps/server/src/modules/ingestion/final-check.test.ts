// The last check in normalizeItem. Every value it covers is already checked on the way in, so no item from
// ITJobs can reach it today. It exists for a fault in the code that builds a listing. These tests simulate
// such faults in two helpers whose output nothing else checks, and prove that the check drops that one
// listing, writes nothing of it and quotes nothing. Every name here is invented; the server is a local fake.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { type Database, openDatabase } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { createLogger } from '../../logging.ts';
import { createItJobsClient } from '../sources/itjobs/client.ts';
import { type FakeItJobs, startFakeItJobs, testKey } from '../sources/itjobs/fake-server.ts';
import { itJobsItem } from '../sources/itjobs/fixtures.ts';
import { normalizeItem } from '../sources/itjobs/normalize.ts';
import { createItJobsSource } from '../sources/itjobs/source.ts';
import { importSource } from './import-source.ts';

const fault = vi.hoisted(() => ({ marker: 'gatilho-de-falha-simulada', time: '2026-06-15 12:34:56' }));

// A completeness value that does not exist, for texts that carry the marker.
vi.mock('../facts/extract-facts.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../facts/extract-facts.ts')>();
  return {
    ...original,
    completenessOf: (text: string) => (text.includes(fault.marker) ? ('partial' as never) : original.completenessOf(text)),
  };
});
// A date that is not a date, for one exact time.
vi.mock('../sources/lisbon-time.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../sources/lisbon-time.ts')>();
  return { ...original, parseLisbonTime: (value: string) => (value === fault.time ? new Date(Number.NaN) : original.parseLisbonTime(value)) };
});

const NAMES = ['Ondina Vasconcelos', 'Brízida Quaresma', 'Teodolinda Marçal'] as const;
const FORBIDDEN = [...NAMES.flatMap((name) => [name, ...name.split(' ')]), 'Brizida', 'Marcal', fault.marker, 'example.com'];

/** An invented advertisement with names in its title, text, company and contacts. */
function advertisement(id: number, changes: Record<string, unknown> = {}) {
  return itJobsItem({
    id,
    title: `Técnico Linux Júnior — equipa de ${NAMES[0]}`,
    body: `<p>Requisitos: Linux. Fale com ${NAMES[1]} (brizida@example.com).</p><p>${'Suporte a utilizadores. '.repeat(20)}</p>`,
    company: { id: 77, name: `${NAMES[2]} Unipessoal`, email: 'teodolinda@example.com' },
    ...changes,
  });
}

test.each<[string, Record<string, unknown>]>([
  ['a completeness that does not exist', { body: `<p>${NAMES[1]} ${fault.marker}</p>` }],
  ['a date that is not a date', { publishedAt: fault.time }],
])('drops the listing when its building gives %s', (_name, changes) => {
  expect(normalizeItem(advertisement(500001))).not.toBeNull();
  expect(normalizeItem(advertisement(500001, changes))).toBeNull();
});

describe('during an import', () => {
  let fake: FakeItJobs;
  let folder: string;
  let db: Database;
  let logs: string;

  beforeEach(async () => {
    fake = await startFakeItJobs();
    folder = mkdtempSync(join(tmpdir(), 'jobfinder-final-check-'));
    db = openDatabase(join(folder, 'jobfinder.db'));
    runMigrations(db);
    logs = '';
  });
  afterEach(async () => {
    if (db.sqlite.open) db.close();
    rmSync(folder, { recursive: true, force: true });
    await fake.close();
  });

  test('only the faulty listings are lost: nothing of them is stored, logged or recorded as an error', async () => {
    fake.items = [
      advertisement(500001),
      advertisement(500002, { body: `<p>Contacte ${NAMES[1]}: ${fault.marker}</p>` }),
      advertisement(500003, { publishedAt: fault.time }),
    ];
    // The most detailed level, so that anything logged at all is checked.
    const logger = createLogger('import', 'trace', { write: (line) => void (logs += line) });
    const client = createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0, retryDelaysMs: [1] });
    const result = await importSource(createItJobsSource(client, logger), { db, logger, signal: new AbortController().signal });

    // Without the check, saving would refuse the listing and fail the whole import.
    expect(result).toEqual({ status: 'completed', error: null, created: 1, updated: 0, unchanged: 0, rejected: 2 });
    expect(db.sqlite.prepare('SELECT external_id FROM job_listings').pluck().all()).toEqual(['500001']);
    expect(db.sqlite.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(1);
    expect(db.sqlite.prepare('SELECT status, error FROM source_syncs').all()).toEqual([{ status: 'completed', error: null }]);
    expect(logs).toContain('Listing that could not be used');
    expect(logs).toContain('"externalId":"500002"');

    // Read while open, when the log of recent writes (-wal) still exists, and again after closing.
    const path = join(folder, 'jobfinder.db');
    const read = () =>
      [path, `${path}-wal`, `${path}-journal`]
        .filter((file) => existsSync(file))
        .map((file) => readFileSync(file).toString('latin1') + readFileSync(file).toString('utf8'))
        .join('');
    expect(existsSync(`${path}-wal`)).toBe(true);
    const whileOpen = read();
    db.close();
    const stored = whileOpen + read();
    const seen = `${JSON.stringify(result)}\n${logs}\n${stored}`.toLowerCase();
    expect(FORBIDDEN.filter((forbidden) => seen.includes(forbidden.toLowerCase()))).toEqual([]);
  });
});
