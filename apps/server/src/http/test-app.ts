// Test helper: a real application on a temporary database and web folder.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../database/client.ts';
import { runMigrations } from '../database/migrations.ts';
import { createLogger, type LogLevel } from '../logging.ts';
import { buildApp } from './app.ts';

export const now = new Date('2026-12-10T07:00:00.000Z');
export const ownerHeaders = { host: 'server.example.ts.net:8444', 'tailscale-user-login': 'owner@example.com' };
export const publicOrigin = 'https://server.example.ts.net:8444';

export async function createTestApp(logLevel: LogLevel = 'trace') {
  const folder = mkdtempSync(join(tmpdir(), 'jobfinder-http-'));
  const webRoot = join(folder, 'web');
  mkdirSync(join(webRoot, 'assets'), { recursive: true });
  writeFileSync(join(webRoot, 'index.html'), '<title>JobFinder page</title>');
  writeFileSync(join(webRoot, 'assets', 'app.js'), 'console.log("asset")');

  const db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);

  const logs: string[] = [];
  const app = await buildApp({
    dataDir: folder,
    db,
    version: '1.2.3',
    allowedLogin: 'owner@example.com',
    publicOrigin,
    now: () => now,
    webRoot,
    logger: createLogger('api', logLevel, { write: (line) => void logs.push(line) }),
  });

  return {
    app,
    db,
    dataDir: folder,
    logs: () => logs.join(''),
    async close() {
      await app.close();
      db.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
