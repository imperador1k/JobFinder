import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunities } from '../../database/schema.ts';
import { MAX_ALERT_BYTES, processAlertFolder } from './alerts.ts';

let dir: string;
let db: Database;
let logs: string;
const logger = pino({}, { write: (line: string) => void (logs += line) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jobfinder-alerts-'));
  db = openDatabase(join(dir, 'jobfinder.db'));
  runMigrations(db);
  logs = '';
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('returns zero counts when alerts folder does not exist', async () => {
  const summary = await processAlertFolder(db, dir, () => 1_700_000_000_000, logger);
  expect(summary).toEqual({ files: 0, links: 0, added: 0, failed: 0 });
  expect(logs).toBe('');
});

test('extracts supported links from local .eml files, deletes original files and keeps no email content', async () => {
  const alertsDir = join(dir, 'alerts');
  mkdirSync(alertsDir, { recursive: true });
  const secretSender = 'private-candidate@example.com';
  const secretSubject = 'CONFIDENTIAL_ALERT_SUBJECT_TOKEN';
  const emlPath = join(alertsDir, 'linkedin-alert.eml');
  writeFileSync(
    emlPath,
    [
      `From: ${secretSender}`,
      `Subject: ${secretSubject}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      '<a href=3D"https://www.linkedin.com/comm/jobs/view/987654?tracking=3Dsecret">Vaga</a>',
      '<a href=3D"https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=3Demail">Himalayas</a>',
    ].join('\r\n'),
  );
  // Non-eml and dotfile entries are ignored and preserved untouched.
  const readmePath = join(alertsDir, 'README.txt');
  const dotPath = join(alertsDir, '.keep.eml');
  writeFileSync(readmePath, 'https://www.linkedin.com/jobs/view/111111');
  writeFileSync(dotPath, 'https://www.linkedin.com/jobs/view/222222');

  const summary = await processAlertFolder(db, dir, () => 1_700_000_000_000, logger);
  expect(summary).toEqual({ files: 1, links: 2, added: 2, failed: 0 });
  expect(existsSync(emlPath)).toBe(false);
  expect(existsSync(readmePath)).toBe(true);
  expect(existsSync(dotPath)).toBe(true);

  const rows = db.orm.select().from(opportunities).all();
  expect(rows.map((r) => r.key).sort()).toEqual([
    'Himalayas:acme/junior-linux-engineer',
    'LinkedIn:987654',
  ]);
  expect(JSON.stringify(rows)).not.toContain(secretSender);
  expect(JSON.stringify(rows)).not.toContain(secretSubject);
  expect(JSON.stringify(rows)).not.toContain('tracking=secret');
  expect(logs).not.toContain(secretSender);
  expect(logs).not.toContain(secretSubject);
  expect(logs).not.toContain('linkedin-alert.eml');
});

test('deduplicates repeated links across .eml files and discards oversized files safely', async () => {
  const alertsDir = join(dir, 'alerts');
  mkdirSync(alertsDir, { recursive: true });
  const first = join(alertsDir, '01-first.eml');
  const second = join(alertsDir, '02-second.eml');
  const oversized = join(alertsDir, '03-oversized.eml');
  const link = 'https://www.linkedin.com/jobs/view/555666';

  writeFileSync(first, `Subject: First\r\n\r\n${link}`);
  writeFileSync(second, `Subject: Second\r\n\r\n${link}`);
  writeFileSync(oversized, Buffer.alloc(MAX_ALERT_BYTES + 1, 'a'));

  const summary = await processAlertFolder(db, dir, () => 1_700_000_000_000, logger);
  expect(summary).toEqual({ files: 3, links: 2, added: 1, failed: 1 });
  expect(existsSync(first)).toBe(false);
  expect(existsSync(second)).toBe(false);
  expect(existsSync(oversized)).toBe(false);
  expect(logs).toContain('oversized');
  expect(logs).not.toContain('03-oversized.eml');
});
