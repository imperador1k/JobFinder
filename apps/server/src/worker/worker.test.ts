import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Database, openDatabase } from '../database/client.ts';
import { readHeartbeat } from '../database/heartbeats.ts';
import { runMigrations } from '../database/migrations.ts';
import { runWorker } from './worker.ts';

let folder: string;
let db: Database;
let stop: AbortController;
let running: Promise<void> | undefined;
let logs: string;
const logger = pino({}, { write: (line: string) => void (logs += line) });

function start(intervalMs?: number, now?: () => Date): Promise<void> {
  running = runWorker({ db, logger, signal: stop.signal, intervalMs, now });
  return running;
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-worker-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
  stop = new AbortController();
  running = undefined;
  logs = '';
});

afterEach(async () => {
  stop.abort();
  await running;
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test('reports itself alive immediately, not after the first interval', () => {
  const now = new Date('2026-12-10T07:00:00.000Z');
  start(30_000, () => now);
  expect(readHeartbeat(db, 'worker')).toEqual(now);
});

test('keeps reporting', async () => {
  let tick = 0;
  start(5, () => new Date(++tick));
  await vi.waitFor(() => expect(readHeartbeat(db, 'worker')!.getTime()).toBeGreaterThan(2));
});

test('stops promptly during a long wait', async () => {
  const finished = start(30_000);
  const before = performance.now();
  stop.abort();
  await finished;
  expect(performance.now() - before).toBeLessThan(1000);
});

test('does nothing when asked to stop before it starts', async () => {
  stop.abort();
  await start();
  expect(readHeartbeat(db, 'worker')).toBeNull();
});

test('survives a failed write and recovers', async () => {
  db.sqlite.exec('ALTER TABLE process_heartbeats RENAME TO hidden');
  start(5);
  await vi.waitFor(() => expect(logs).toContain('Heartbeat failed'));
  db.sqlite.exec('ALTER TABLE hidden RENAME TO process_heartbeats');
  await vi.waitFor(() => expect(readHeartbeat(db, 'worker')).not.toBeNull());
});
