import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Database, openDatabase } from '../database/client.ts';
import { readHeartbeat } from '../database/heartbeats.ts';
import { runMigrations } from '../database/migrations.ts';
import { defaults } from '@jobfinder/shared';
import { setPreferences } from '../modules/discovery/store.ts';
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
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

test('keeps Telegram disabled without explicit opt-in configuration', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal('fetch', request);
  const fixed = new Date('2026-12-23T07:05:00.000Z');
  running = runWorker({
    db,
    logger,
    signal: stop.signal,
    intervalMs: 5,
    now: () => fixed,
    dataDir: folder,
  });
  await vi.waitFor(() => expect(readHeartbeat(db, 'worker')).toEqual(fixed));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(request).not.toHaveBeenCalled();
});

test('sends the optional Telegram daily summary with mocked fetch and keeps running', async () => {
  const token = '123456:TEST_TOKEN_VALID_1234567890';
  const chatId = '987654321';
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal('fetch', request);
  const fixed = new Date('2026-12-23T07:05:00.000Z');
  running = runWorker({
    db,
    logger,
    signal: stop.signal,
    intervalMs: 5,
    now: () => fixed,
    telegram: { state: 'enabled', botToken: token, chatId, dailyTime: '07:00' },
  });
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  expect(readHeartbeat(db, 'worker')).toEqual(fixed);
  const body = JSON.parse(String(request.mock.calls[0]![1].body)) as {
    text: string;
    chat_id: string;
  };
  expect(body.chat_id).toBe(chatId);
  expect(body.text).toContain('JobFinder — revisão diária');
  expect(body.text).not.toContain(token);
  expect(logs).toContain('Telegram daily notification sent');
  expect(logs).not.toContain(token);
  expect(logs).not.toContain(chatId);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(request).toHaveBeenCalledOnce();
});

test('reports invalid Telegram configuration without failing the worker or calling network', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal('fetch', request);
  const fixed = new Date('2026-12-23T07:05:00.000Z');
  running = runWorker({
    db,
    logger,
    signal: stop.signal,
    intervalMs: 5,
    now: () => fixed,
    telegram: { state: 'invalid', reason: 'invalid_token' },
  });
  await vi.waitFor(() => expect(logs).toContain('Telegram configuration invalid'));
  expect(readHeartbeat(db, 'worker')).toEqual(fixed);
  expect(request).not.toHaveBeenCalled();
});

test('uses an optional private Himalayas key for daily discovery without logging or storing it', async () => {
  const key = 'hml_worker_secret_1234567890';
  writeFileSync(join(folder, '.env.himalayas'), `HIMALAYAS_API_KEY=${key}\n`);
  setPreferences(db, { ...defaults, daily: true, dailyTime: '07:00' }, Date.now());
  const calls: { url: string; auth: string | undefined }[] = [];
  const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const endpoint = new URL(String(input));
    calls.push({
      url: String(input),
      auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
    });
    if (endpoint.hostname === 'himalayas.app') {
      return Response.json({ updatedAt: 0, offset: 0, limit: 20, totalCount: 0, jobs: [] });
    }
    if (endpoint.hostname === 'jobicy.com') {
      return Response.json({ success: true, appliedFilters: { geo: 'portugal' }, jobs: [] });
    }
    if (endpoint.hostname === 'remotive.com') return Response.json({ jobs: [] });
    if (endpoint.hostname === 'api.smartrecruiters.com') {
      return Response.json({ offset: 0, totalFound: 0, content: [] });
    }
    if (endpoint.hostname === 'boards-api.greenhouse.io' || endpoint.hostname === 'api.ashbyhq.com') {
      return Response.json({ jobs: [] });
    }
    throw new Error('unexpected provider');
  });
  vi.stubGlobal('fetch', request);
  const fixed = new Date('2026-12-23T07:05:00.000Z');
  running = runWorker({
    db,
    logger,
    signal: stop.signal,
    intervalMs: 5,
    now: () => fixed,
    dataDir: folder,
  });
  await vi.waitFor(() => {
    const report = db.sqlite.prepare('SELECT report FROM discovery_settings WHERE id = 1').pluck().get() as
      | string
      | null;
    expect(report).toBeTruthy();
    expect(JSON.parse(report!).sourcesSuccessful).toContain('Himalayas');
  });
  const himalayasCalls = calls.filter((call) => call.url.startsWith('https://himalayas.app/'));
  expect(himalayasCalls.length).toBeGreaterThan(0);
  for (const call of himalayasCalls) expect(call.auth).toBe('Bearer ' + key);
  for (const call of calls) {
    if (!call.url.startsWith('https://himalayas.app/')) expect(call.auth).toBeUndefined();
  }
  const stored = JSON.stringify([
    db.sqlite.prepare('SELECT * FROM discovery_settings').all(),
    db.sqlite.prepare('SELECT * FROM preference_history').all(),
    logs,
  ]);
  expect(stored).not.toContain(key);
});

test('processes local .eml files in DATA_DIR/alerts and discards message files', async () => {
  const alertsDir = join(folder, 'alerts');
  mkdirSync(alertsDir, { recursive: true });
  const emlPath = join(alertsDir, 'job-alert.eml');
  const secretSubject = 'PRIVATE_WORKER_ALERT_SUBJECT';
  writeFileSync(
    emlPath,
    `Subject: ${secretSubject}\r\n\r\nhttps://www.linkedin.com/jobs/view/445566`,
  );
  const fixed = new Date('2026-12-23T07:05:00.000Z');
  running = runWorker({
    db,
    logger,
    signal: stop.signal,
    intervalMs: 5,
    now: () => fixed,
    dataDir: folder,
  });
  await vi.waitFor(() => expect(logs).toContain('Local alert folder processed'));
  expect(existsSync(emlPath)).toBe(false);
  const row = db.sqlite.prepare("SELECT key FROM opportunities WHERE key = 'LinkedIn:445566'").get();
  expect(row).toEqual({ key: 'LinkedIn:445566' });
  expect(logs).not.toContain(secretSubject);
  expect(logs).not.toContain('job-alert.eml');
});
