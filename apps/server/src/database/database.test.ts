import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ConfigError } from '../config/config.ts';
import { describeStartupError, exitCodeFor } from '../startup.ts';
import { type Database, openDatabase, writeTransaction } from './client.ts';
import { readHeartbeat, recordHeartbeat } from './heartbeats.ts';
import { assertSchemaCurrent, runMigrations, SchemaVersionError } from './migrations.ts';

const t0 = new Date('2026-12-10T07:00:00.000Z');
const t1 = new Date('2026-12-10T07:00:30.000Z');

let folder: string;
let path: string;
let opened: Database[];

function open(): Database {
  const db = openDatabase(path);
  opened.push(db);
  return db;
}

function schemaProblem(db: Database): string | undefined {
  try {
    assertSchemaCurrent(db);
    return undefined;
  } catch (error) {
    if (error instanceof SchemaVersionError) return error.reason;
    throw error;
  }
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-db-'));
  path = join(folder, 'dados pessoais é', 'jobfinder.db');
  opened = [];
});

afterEach(() => {
  // Windows refuses to delete files that are still open.
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('connection', () => {
  test('creates a missing folder whose name has spaces and accents', () => {
    open();
    expect(existsSync(path)).toBe(true);
  });

  test('enables foreign keys, WAL and a five-second busy timeout', () => {
    const { sqlite } = open();
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  describe('while another process sets up the same new database', () => {
    beforeEach(() => mkdirSync(dirname(path)));
    afterEach(() => vi.restoreAllMocks());

    test('waits for it to finish', async () => {
      // A thread, because openDatabase blocks this one while it waits.
      const other = new Worker(
        `const { parentPort, workerData } = require('node:worker_threads');
         const db = new (require(workerData.library))(workerData.path);
         db.exec('BEGIN IMMEDIATE');
         parentPort.postMessage('locked');
         setTimeout(() => { db.exec('COMMIT'); db.close(); }, 300);`,
        { eval: true, workerData: { library: fileURLToPath(import.meta.resolve('better-sqlite3')), path } },
      );
      const finished = once(other, 'exit');
      await once(other, 'message');

      try {
        expect(open().sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
      } finally {
        await finished;
      }
    });

    // Simulated, because these depend on timing inside SQLite.
    test.each(['SQLITE_BUSY_RECOVERY', 'SQLITE_LOCKED'])('tries again after %s', (code) => {
      const { pragma } = BetterSqlite3.prototype;
      let failures = 0;
      vi.spyOn(BetterSqlite3.prototype, 'pragma').mockImplementation(function (this: BetterSqlite3.Database, source, options) {
        if (source === 'journal_mode = WAL' && failures++ === 0) throw new BetterSqlite3.SqliteError('locked', code);
        return pragma.call(this, source, options);
      });
      expect(open().sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    });

    test('gives up after five seconds and closes its connection', { timeout: 15_000 }, () => {
      const other = new BetterSqlite3(path);
      other.exec('BEGIN IMMEDIATE');
      const close = vi.spyOn(BetterSqlite3.prototype, 'close');
      const before = performance.now();
      try {
        expect(open).toThrow(expect.objectContaining({ code: 'SQLITE_BUSY' }));
        const waited = performance.now() - before;
        expect(waited).toBeGreaterThanOrEqual(4900);
        expect(waited).toBeLessThan(6500);
        expect(close).toHaveBeenCalledTimes(1);
      } finally {
        other.close();
      }
    });
  });

  test('does not retry other errors, and closes its connection', () => {
    mkdirSync(dirname(path));
    writeFileSync(path, 'This is not a database. '.repeat(100));
    const pragma = vi.spyOn(BetterSqlite3.prototype, 'pragma');
    const close = vi.spyOn(BetterSqlite3.prototype, 'close');
    try {
      expect(open).toThrow(expect.objectContaining({ code: 'SQLITE_NOTADB' }));
      expect(pragma.mock.calls.filter(([source]) => source.startsWith('journal_mode'))).toHaveLength(1);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('writeTransaction', () => {
  test('returns the result and commits', () => {
    const db = open();
    runMigrations(db);
    expect(writeTransaction(db, () => (recordHeartbeat(db, 'worker', t0), 'done'))).toBe('done');
    expect(readHeartbeat(open(), 'worker')).toEqual(t0);
  });

  test('rolls back everything when the work fails', () => {
    const db = open();
    runMigrations(db);
    expect(() =>
      writeTransaction(db, () => {
        recordHeartbeat(db, 'worker', t0);
        throw new Error('work failed');
      }),
    ).toThrow('work failed');
    expect(readHeartbeat(db, 'worker')).toBeNull();
  });

  test('holds the write lock from its first moment', () => {
    const db = open();
    const other = open();
    other.sqlite.pragma('busy_timeout = 0');
    writeTransaction(db, () => {
      expect(() => writeTransaction(other, () => undefined)).toThrow(expect.objectContaining({ code: 'SQLITE_BUSY' }));
    });
  });

  test('rejects asynchronous work, which would hold the lock while waiting', () => {
    const db = open();
    runMigrations(db);
    expect(() =>
      writeTransaction(db, async () => {
        recordHeartbeat(db, 'worker', t0);
      }),
    ).toThrow(/promise/);
    expect(readHeartbeat(db, 'worker')).toBeNull();
  });
});

describe('migrations', () => {
  test('opening a database does not migrate it', () => {
    expect(schemaProblem(open())).toBe('outdated');
  });

  test('migrating twice keeps the data', () => {
    const db = open();
    runMigrations(db);
    recordHeartbeat(db, 'worker', t0);
    runMigrations(db);
    expect(schemaProblem(db)).toBeUndefined();
    expect(readHeartbeat(db, 'worker')).toEqual(t0);
  });

  test('a Phase 0 database gets the job tables and keeps its data', () => {
    const current = resolve(import.meta.dirname, '../../drizzle');
    const phase0 = join(folder, 'phase-0');
    mkdirSync(join(phase0, 'meta'), { recursive: true });
    copyFileSync(join(current, '0000_process_heartbeats.sql'), join(phase0, '0000_process_heartbeats.sql'));
    const journal = JSON.parse(readFileSync(join(current, 'meta/_journal.json'), 'utf8'));
    writeFileSync(join(phase0, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }));

    const db = open();
    runMigrations(db, phase0);
    recordHeartbeat(db, 'worker', t0);
    expect(schemaProblem(db)).toBe('outdated');

    runMigrations(db);
    expect(schemaProblem(db)).toBeUndefined();
    expect(readHeartbeat(db, 'worker')).toEqual(t0);
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
    expect(tables).toEqual(expect.arrayContaining(['jobs', 'job_listings', 'source_syncs']));
  });

  describe('that rebuild a table', () => {
    function writeMigrations(...steps: string[]): string {
      const migrations = join(folder, 'migrations');
      mkdirSync(join(migrations, 'meta'), { recursive: true });
      const entries = steps.map((statements, index) => {
        writeFileSync(join(migrations, `${index}.sql`), statements);
        return { idx: index, when: index + 1, tag: String(index), breakpoints: true };
      });
      writeFileSync(join(migrations, 'meta', '_journal.json'), JSON.stringify({ entries }));
      return migrations;
    }
    const next = '--> statement-breakpoint';
    const create = `CREATE TABLE parent (id INTEGER PRIMARY KEY);${next}
      CREATE TABLE child (parent_id INTEGER REFERENCES parent(id) ON DELETE CASCADE);`;

    test('keep rows that reference it, and leave foreign keys on', () => {
      const db = open();
      runMigrations(db, writeMigrations(create));
      db.sqlite.exec('INSERT INTO parent VALUES (1); INSERT INTO child VALUES (1);');
      const rebuild = `CREATE TABLE new_parent (id INTEGER PRIMARY KEY, name TEXT);${next}
        INSERT INTO new_parent (id) SELECT id FROM parent;${next}
        DROP TABLE parent;${next}
        ALTER TABLE new_parent RENAME TO parent;`;
      runMigrations(db, writeMigrations(create, rebuild));
      expect(db.sqlite.prepare('SELECT count(*) FROM child').pluck().get()).toBe(1);
      expect(db.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    });

    test.each([
      ['leaves broken references', 'DELETE FROM parent;', /foreign key/i],
      ['fails halfway', `DELETE FROM child;${next} DELETE FROM missing_table;`, /no such table: missing_table/],
    ])('keep nothing from a migration that %s', (_name, statements, reason) => {
      const db = open();
      runMigrations(db, writeMigrations(create));
      db.sqlite.exec('INSERT INTO parent VALUES (1); INSERT INTO child VALUES (1);');
      const count = (table: string) => db.sqlite.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

      let failure: unknown;
      try {
        runMigrations(db, writeMigrations(create, statements));
      } catch (error) {
        failure = error;
      }
      expect(describeStartupError(failure)).toMatch(reason);
      expect([count('parent'), count('child'), count('__drizzle_migrations')]).toEqual([1, 1, 1]);
      expect(db.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    });
  });

  test('refuses a database from a newer version', () => {
    const db = open();
    runMigrations(db);
    db.sqlite
      .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
      .run('from-the-future', Date.UTC(2099, 0, 1));
    expect(schemaProblem(db)).toBe('newer');
  });
});

describe('heartbeats', () => {
  test('a second connection sees the latest one', () => {
    const db = open();
    runMigrations(db);
    const other = open();
    expect(readHeartbeat(other, 'worker')).toBeNull();
    recordHeartbeat(db, 'worker', t0);
    recordHeartbeat(db, 'worker', t1);
    expect(readHeartbeat(other, 'worker')).toEqual(t1);
  });
});

describe('startup errors', () => {
  test('problems that a restart cannot fix exit with 78', () => {
    expect(exitCodeFor(new SchemaVersionError('outdated'))).toBe(78);
    expect(exitCodeFor(new SchemaVersionError('newer'))).toBe(78);
    expect(exitCodeFor(new ConfigError('PORT'))).toBe(78);
    expect(exitCodeFor(new Error('anything else'))).toBe(1);
  });

  test('say what to do', () => {
    expect(describeStartupError(new SchemaVersionError('outdated'))).toContain('npm run db:migrate');
    expect(describeStartupError(new SchemaVersionError('newer'))).toContain('newer version');
    expect(describeStartupError(new ConfigError('PORT is wrong'))).toBe('PORT is wrong');
  });

  test('include the underlying cause from the system or SQLite', () => {
    const cause = Object.assign(new Error('attempt to write a readonly database'), { code: 'SQLITE_READONLY' });
    expect(describeStartupError(new Error('Query failed', { cause }))).toBe('Query failed. Cause: attempt to write a readonly database');
  });

  test('name, without quoting, any other cause, whose message can repeat what a library read', () => {
    let parsing: unknown;
    try {
      JSON.parse('Ondina Vasconcelos escreveu isto');
    } catch (error) {
      parsing = error;
    }
    const fetching = new TypeError('fetch failed', { cause: parsing });
    expect(describeStartupError(new Error('Check failed', { cause: fetching }))).toBe('Check failed. Cause: TypeError. Cause: SyntaxError');
  });
});
