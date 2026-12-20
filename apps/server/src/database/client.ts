import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.ts';

export interface Database {
  orm: BetterSQLite3Database<typeof schema>;
  sqlite: BetterSqlite3.Database;
  close(): void;
}

const BUSY_TIMEOUT_MS = 5000;
const WAL_RETRY_DELAY_MS = 20;

export function openDatabase(path: string): Database {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // No timeout until WAL is on: enableWal does its own waiting, and the two would add up.
  const sqlite = new BetterSqlite3(path, { timeout: 0 });
  try {
    enableWal(sqlite);
    sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    sqlite.pragma('foreign_keys = ON');
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return { orm: drizzle(sqlite, { schema }), sqlite, close: () => sqlite.close() };
}

/**
 * SQLite can ignore busy_timeout while switching a new database to WAL: if another process is
 * setting it up at the same moment, this fails at once instead of waiting. So wait here.
 */
function enableWal(sqlite: BetterSqlite3.Database): void {
  const deadline = performance.now() + BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      sqlite.pragma('journal_mode = WAL');
      return;
    } catch (error) {
      if (!isBusy(error) || performance.now() >= deadline) throw error;
    }
    // A synchronous pause, because opening the database is synchronous.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, WAL_RETRY_DELAY_MS);
  }
}

/** Includes the detailed codes, such as SQLITE_BUSY_RECOVERY. */
function isBusy(error: unknown): boolean {
  return error instanceof BetterSqlite3.SqliteError && /^SQLITE_(BUSY|LOCKED)(_|$)/.test(error.code);
}

/**
 * Runs a short write. BEGIN IMMEDIATE takes the write lock at the start, so two processes queue
 * instead of failing halfway. The work must be synchronous: do network, AI or PDF work before it.
 */
export function writeTransaction<T>(db: Database, work: () => T): T {
  return db.sqlite.transaction(work).immediate();
}

/** Opens an existing database without writing journal changes, pragmas or directories. */
export function openDatabaseReadOnly(path: string): Database {
  const sqlite = new BetterSqlite3(path, { readonly: true, fileMustExist: true, timeout: BUSY_TIMEOUT_MS });
  try {
    sqlite.pragma('query_only = ON');
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return { orm: drizzle(sqlite, { schema }), sqlite, close: () => sqlite.close() };
}
