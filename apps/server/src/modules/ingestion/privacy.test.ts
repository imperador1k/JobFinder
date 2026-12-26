// Proves that nothing written by a source reaches the database, the log or an error. Every name and
// advertisement here is invented, and every test uses a local fake server, never the real ITJobs.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { type Database, openDatabase, writeTransaction } from '../../database/client.ts';
import { himalayas } from '../discovery/feeds.ts';
import { inbox, insert } from '../discovery/store.ts';
import { runMigrations } from '../../database/migrations.ts';
import { createLogger } from '../../logging.ts';
import { canonicalUrl, type Listing } from '../facts/facts.ts';
import * as taxonomy from '../facts/taxonomy.ts';
import { createItJobsClient } from '../sources/itjobs/client.ts';
import { type FakeItJobs, sendJson, startFakeItJobs, testKey } from '../sources/itjobs/fake-server.ts';
import { itJobsItem } from '../sources/itjobs/fixtures.ts';
import { normalizeItem } from '../sources/itjobs/normalize.ts';
import { createItJobsSource } from '../sources/itjobs/source.ts';
import type { JobSource } from '../sources/source.ts';
import { importSource } from './import-source.ts';
import { saveListing } from './save-listing.ts';

const NAMES = ['Ondina Vasconcelos', 'Brízida Quaresma', 'Teodolinda Marçal', 'Anacleto Fagundes', 'Zulmira Pestana'] as const;
const MARKER = 'frase-marcadora-irrepetivel';
/** Every name, also in the forms that simplified text and JSON would give it. */
const FORBIDDEN = [
  ...NAMES.flatMap((name) => [name, ...name.split(' ')]),
  ...NAMES.flatMap((name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(' ')),
  MARKER, 'example.com', '912 345 678', '912345678',
];

/** An invented advertisement with a person's name in every field the API has, and in some it does not. */
function advertisement(id: number | string) {
  const [ondina, brizida, teodolinda, anacleto, zulmira] = NAMES;
  return itJobsItem({
    id,
    title: `Técnico de Suporte Linux Júnior — equipa de ${ondina}`,
    body: [
      `<h3>Sobre a ${teodolinda} Unipessoal</h3><p>${MARKER}</p>`,
      `<p>Responsabilidades:</p><ul><li>Apoio aos utilizadores, com ${anacleto}</li></ul>`,
      `<p>Requisitos:</p><ul><li>Experiência mínima de 1 ano com Linux, como a ${zulmira}</li>`,
      '<li>Inglês fluente</li></ul>',
      `<p>Contacto: ${brizida} (<a href="mailto:brizida.quaresma@example.com">brizida.quaresma@example.com</a>, 912 345 678)</p>`,
      `<p>${ondina.repeat(3)}</p>`,
    ].join(''),
    ref: `${ondina} #1`,
    slug: 'tecnico-equipa-de-ondina-vasconcelos',
    company: { id: 77, name: `${teodolinda} Unipessoal`, description: brizida, address: anacleto, phone: 912345678, email: 'zulmira@example.com', url: 'https://example.com/zulmira', slug: 'teodolinda-marcal' },
    companyId: 77,
    locations: [{ id: 14, name: 'Lisboa' }, { id: 99, name: `Casa de ${zulmira}` }],
    types: [{ id: 1, name: `Full Time (${anacleto})` }],
    contracts: [{ id: 2, name: `Sem termo, ${brizida}` }, { id: 9, name: ondina }],
    country: 'PT',
    recruiter: { name: ondina, email: 'ondina@example.com' },
    applyEmail: 'brizida@example.com',
  });
}

let fake: FakeItJobs;
let folder: string;
let db: Database;
let logs: string;

beforeEach(async () => {
  fake = await startFakeItJobs();
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-privacy-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
  logs = '';
});
afterEach(async () => {
  if (db.sqlite.open) db.close();
  rmSync(folder, { recursive: true, force: true });
  await fake.close();
});

// The most detailed level, so that anything logged at all is checked.
const logger = createLogger('import', 'trace', { write: (line) => void (logs += line) });
function runImport() {
  const client = createItJobsClient({ apiKey: testKey, baseUrl: fake.baseUrl, intervalMs: 0, retryDelaysMs: [1] });
  return importSource(createItJobsSource(client, logger), { db, logger, signal: new AbortController().signal });
}

/**
 * The database as bytes, with the files SQLite keeps beside it: read while open, when the log of recent
 * writes (-wal) still exists, and again after closing, when it has been merged into the main file.
 */
function databaseBytes(): string {
  const path = join(folder, 'jobfinder.db');
  const read = () =>
    [path, `${path}-wal`, `${path}-journal`]
      .filter((file) => existsSync(file))
      .map((file) => readFileSync(file).toString('latin1') + readFileSync(file).toString('utf8'))
      .join('');
  const open = read();
  expect(existsSync(`${path}-wal`)).toBe(true);
  db.close();
  return open + read();
}

function expectNoneOf(text: string): void {
  expect(FORBIDDEN.filter((forbidden) => text.toLowerCase().includes(forbidden.toLowerCase()))).toEqual([]);
}

describe('an advertisement with names everywhere', () => {
  test('is imported as fixed values, with names in neither the database nor the log', async () => {
    fake.items = [advertisement(500001), advertisement('Ondina Vasconcelos'), { id: 500003, title: NAMES[1], body: NAMES[2] }];
    const result = await runImport();

    expect(result).toEqual({ status: 'completed', error: null, created: 2, updated: 0, unchanged: 0, rejected: 1 });
    expect(logs).toContain('Some fields could not be understood');
    expect(logs).toContain('Listing that could not be used');
    expectNoneOf(JSON.stringify(result) + logs);
    expectNoneOf(databaseBytes());
  });

  test('also when the import fails on it', async () => {
    fake.items = [advertisement(500001), ...Array.from({ length: 100 }, (_, index) => advertisement(600000 + index))];
    fake.next = [() => false, (response) => void response.end(`<html>${NAMES.join(' ')} ${MARKER}</html>`)];
    const result = await runImport();
    expect(result).toMatchObject({ status: 'failed', error: expect.stringMatching(/^invalid_response: /) });
    expectNoneOf(JSON.stringify(result) + logs);
    expectNoneOf(databaseBytes());
  });

  test.each<[string, (response: Parameters<FakeItJobs['next'][number]>[0]) => void]>([
    ['an error message', (response) => sendJson(response, { error: { message: `${NAMES[0]} ${MARKER}` } })],
    ['a key error message', (response) => sendJson(response, { error: { message: `API key of ${NAMES[0]}` } })],
    ['a list in another format', (response) => sendJson(response, { total: NAMES[0], page: 1, limit: 100, results: [] })],
  ])('and %s from the server', async (_name, answer) => {
    fake.next = [answer];
    const result = await runImport();
    expect(result.status).toBe('failed');
    expectNoneOf(JSON.stringify(result) + logs);
    expectNoneOf(databaseBytes());
  });
});

describe('failures the code does not expect', () => {
  function runWith(fetchAll: JobSource['fetchAll']) {
    return importSource({ name: 'itjobs', fetchAll }, { db, logger, signal: new AbortController().signal });
  }

  test('an error caused by a library that quotes what it read', async () => {
    const result = await runWith(async function* () {
      try {
        JSON.parse(`${NAMES[0]} ${MARKER}`);
      } catch (cause) {
        throw new Error('Reading failed', { cause });
      }
      yield { listings: [], rejected: 0 };
    });
    expect(result).toMatchObject({ status: 'failed', error: 'internal: see the log' });
    expect(logs).toContain('SyntaxError');
    expectNoneOf(JSON.stringify(result) + logs);
    expectNoneOf(databaseBytes());
  });

  test('a listing that skipped normalisation and holds a name', async () => {
    const listing = normalizeItem(itJobsItem())!.listing;
    const result = await runWith(async function* () {
      yield { listings: [{ ...listing, facts: { ...listing.facts, roles: [NAMES[0]] } } as unknown as Listing], rejected: 0 };
    });
    expect(result).toMatchObject({ status: 'failed', error: 'internal: see the log', created: 0 });
    expect(logs).toContain('ZodError');
    expectNoneOf(JSON.stringify(result) + logs);
    expectNoneOf(databaseBytes());
  });
});

describe('the database holds only allowed values', () => {
  const allowedText = new Set<string>(Object.values(taxonomy).flatMap((value) => (Array.isArray(value) ? (value as string[]) : [])));
  const allowedSyncText = new Set(['running', 'completed', 'failed']);
  /** Every message the code can record, with numbers and field names of the API as the only variables. */
  const SYNC_ERRORS = [
    /^authentication: ITJobs did not accept the key in ITJOBS_API_KEY: (?:no key was sent|the key is not valid|reason not recognised|status \d{3})$/,
    /^refused: ITJobs refused the request(?: with status \d{3})?$/,
    /^refused: Real ITJobs listings are paused$/,
    /^invalid_response: ITJobs did not answer with JSON$/,
    /^invalid_response: ITJobs sent a list in an unexpected format: (?:total|page|limit|results|the whole answer)(?:, (?:total|page|limit|results))*$/,
    /^invalid_response: ITJobs sent page \d+ instead of page \d+$/,
    /^(?:unavailable|rate_limited): ITJobs (?:took too long to answer|could not be reached|asked for fewer requests|failed with status \d{3}) \(attempts: \d+\)$/,
    /^incomplete: ITJobs (?:repeated the same listings on page \d+|announced \d+ listings but sent \d+)$/,
    /^(?:internal: see the log|interrupted)$/,
  ];
  /** The names the facts object uses for its own fields. */
  const FACT_KEYS = new Set(['roles', 'seniority', 'experienceRequirements', 'area', 'experienceYears', 'min', 'max', 'education', 'technologies', 'certifications', 'languages', 'responsibilities', 'workRequirements', 'workModelsInText', 'adLanguage', 'code', 'requirement', 'level']);

  /** Strings in a JSON value, with the names of object fields, which must be the code's own. */
  function stringsIn(value: unknown, strings: string[], keys: string[]): void {
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) for (const item of value) stringsIn(item, strings, keys);
    else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        keys.push(key);
        stringsIn(item, strings, keys);
      }
    }
  }
  const JSON_COLUMNS = new Set(['locations', 'employment_types', 'contracts', 'facts']);

  /** Every text value in every table, each checked against the lists or a strict pattern. */
  function textNotAllowed(): string[] {
    const wrong: string[] = [];
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'").pluck().all() as string[];
    for (const table of tables) {
      for (const row of db.sqlite.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[]) {
        for (const [column, value] of Object.entries(row)) {
          if (typeof value !== 'string') continue;
          const strings: string[] = [];
          const keys: string[] = [];
          if (JSON_COLUMNS.has(column)) stringsIn(JSON.parse(value), strings, keys);
          else strings.push(value);
          for (const key of keys) if (column !== 'facts' || !FACT_KEYS.has(key)) wrong.push(`${table}.${column} key`);
          for (const text of strings) {
            const ok =
              allowedText.has(text) ||
              (table === 'source_syncs' && column === 'status' && allowedSyncText.has(text)) ||
              (table === 'source_syncs' && column === 'error' && SYNC_ERRORS.some((template) => template.test(text))) ||
              (table === 'process_heartbeats' && column === 'name' && text === 'worker') ||
              (column === 'external_id' && /^\d{1,15}$/.test(text)) ||
              (column === 'url' && text === canonicalUrl(String(row.external_id))) ||
              (column === 'country_code' && /^[A-Z]{2}$/.test(text));
            if (!ok) wrong.push(`${table}.${column}`);
          }
        }
      }
    }
    return wrong;
  }

  test('after imports of advertisements full of names, and a failed import', async () => {
    fake.items = [advertisement(500001), advertisement(500002), itJobsItem({ id: 500004, country: 'ES', salaryMin: 0 })];
    await runImport();
    fake.next = [(response) => sendJson(response, { error: { message: NAMES[0] } })];
    await runImport();
    expect(db.sqlite.prepare('SELECT count(*) FROM job_listings').pluck().get()).toBe(3);
    expect(db.sqlite.prepare('SELECT count(*) FROM source_syncs WHERE error IS NOT NULL').pluck().get()).toBe(1);
    expect(textNotAllowed()).toEqual([]);
  });

  test('the check itself finds a name in any place, a field name included', async () => {
    fake.items = [itJobsItem()];
    await runImport();
    expect(textNotAllowed()).toEqual([]);
    db.sqlite.exec(`UPDATE job_listings SET locations = '["${NAMES[0]}"]', facts = json_set(facts, '$.${NAMES[0].split(' ')[0]}', 1)`);
    db.sqlite.exec(`UPDATE source_syncs SET error = 'refused: ITJobs refused the request: ${NAMES[0]}'`);
    expect(textNotAllowed()).toEqual(['job_listings.locations', 'job_listings.facts key', 'source_syncs.error']);
  });

  test('job_listings has no column for text from the source', () => {
    const columns = db.sqlite.prepare("SELECT name FROM pragma_table_info('job_listings')").pluck().all();
    expect(columns).toEqual([
      'id', 'job_id', 'source', 'external_id', 'url', 'completeness', 'locations', 'country_code', 'work_model',
      'employment_types', 'contracts', 'salary_min', 'salary_max', 'salary_currency', 'salary_period', 'salary_tax',
      'facts', 'facts_version', 'published_at', 'source_updated_at', 'first_seen_at', 'last_seen_at',
    ]);
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all();
    expect(tables).toEqual([
      '__drizzle_migrations', 'analysis_queue_settings', 'application_checklist', 'application_state_history',
      'cv_versions', 'discovery_settings', 'job_listings', 'jobs', 'opportunities', 'opportunity_analyses',
      'preference_history', 'process_heartbeats', 'source_syncs', 'telegram_state',
    ]);
    const preferenceColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('preference_history')").pluck().all();
    expect(preferenceColumns).toEqual(['id', 'saved_at', 'preferences']);
    const telegramColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('telegram_state')").pluck().all();
    expect(telegramColumns).toEqual(['id', 'last_sent_at', 'last_attempt_at', 'attempts']);
    const checklistColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('application_checklist')").pluck().all();
    expect(checklistColumns).toEqual(['opportunity_key', 'item', 'checked_at']);
    const stateHistoryColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('application_state_history')").pluck().all();
    expect(stateHistoryColumns).toEqual(['id', 'opportunity_key', 'state', 'changed_at']);
    const opportunityColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('opportunities')").pluck().all();
    expect(opportunityColumns).toEqual([
      'key', 'details', 'state', 'added', 'published', 'jobicy_url', 'application_url',
      'verified_at', 'closed_at', 'expires_at',
    ]);
    const discoveryColumns = db.sqlite.prepare("SELECT name FROM pragma_table_info('discovery_settings')").pluck().all();
    expect(discoveryColumns).toEqual([
      'id', 'preferences', 'report', 'lease_until', 'jobicy_checked', 'remotive_checked',
      'daily_completed_at', 'himalayas_checked',
    ]);
  });

  describe('saving refuses, and writes nothing, when given', () => {
    const listing = normalizeItem(itJobsItem())!.listing;
    test.each<[string, Record<string, unknown>]>([
      ['a title', { title: NAMES[0] }],
      ['a company', { company: NAMES[0] }],
      ['a description', { description: NAMES[0] }],
      ['the original answer', { raw: { body: NAMES[0] } }],
      ['a name as a place', { locations: [NAMES[0]] }],
      ['a name as a fact', { facts: { ...listing.facts, roles: [NAMES[0]] } }],
      ['a fact that does not exist', { facts: { ...listing.facts, recruiter: NAMES[0] } }],
      ['an address with words in it', { url: `${listing.url}/${NAMES[0]}` }],
    ])('%s', (_name, changes) => {
      const attempt = () => writeTransaction(db, () => saveListing(db, { ...listing, ...changes } as Listing, new Date()));
      let message = '';
      try {
        attempt();
      } catch (error) {
        message = String(error) + JSON.stringify(error);
      }
      expect(message).not.toBe('');
      expectNoneOf(message);
      expect(db.sqlite.prepare('SELECT count(*) FROM job_listings').pluck().get()).toBe(0);
    });
  });

  test.each([
    ['external_id', `'${NAMES[0]}'`],
    ['url', `'https://www.itjobs.pt/oferta/500001/${NAMES[0]}'`],
    ['work_model', `'${NAMES[0]}'`],
    ['completeness', `'${NAMES[0]}'`],
    ['country_code', `'${NAMES[0]}'`],
    ['locations', `'"${NAMES[0]}"'`],
    ['facts', `'${NAMES[0]}'`],
    ['salary_currency', `'${NAMES[0]}'`],
  ])('the database itself refuses text in %s', async (column, value) => {
    fake.items = [itJobsItem()];
    await runImport();
    expect(() => db.sqlite.exec(`UPDATE job_listings SET ${column} = ${value}`)).toThrow(/CHECK constraint failed/);
  });
});

test('Himalayas stores only controlled facts, links and timestamps, never provider text or keys', () => {
  const marker = MARKER + '-himalayas';
  const at = Date.parse('2026-12-10T08:00:00Z');
  const [lead] = himalayas(
    {
      updatedAt: Math.floor(at / 1000),
      offset: 0,
      limit: 20,
      totalCount: 1,
      jobs: [
        {
          title: 'Junior Linux Engineer ' + NAMES[0] + ' ' + marker,
          companySlug: 'acme',
          employmentType: 'Full Time',
          seniority: ['Entry-level'],
          locationRestrictions: [],
          pubDate: Math.floor(Date.parse('2026-12-01T00:00:00Z') / 1000),
          expiryDate: Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000),
          applicationLink:
            'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api',
          guid: 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer',
          excerpt: NAMES[1] + ' ' + marker,
          companyName: NAMES[2] + ' Unipessoal',
          companyLogo: 'https://example.com/' + NAMES[3],
          description: '<p>' + NAMES[4] + ' ' + marker + '</p><p>mailto:brizida.quaresma@example.com</p>',
          categories: [NAMES[0]],
          parentCategories: [marker],
        },
      ],
    },
    at,
  );
  expect(lead).toBeDefined();
  writeTransaction(db, () => insert(db, [lead!], at));
  const inboxText = JSON.stringify(inbox(db, undefined, at + 1));
  expectNoneOf(inboxText);
  expectNoneOf(JSON.stringify(lead));
  expectNoneOf(databaseBytes());
});
