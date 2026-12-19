import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type Database, openDatabase } from './client.ts';
import { assertSchemaCurrent, runMigrations } from './migrations.ts';

let folder: string;
let db: Database | undefined;
const current = resolve(import.meta.dirname, '../../drizzle');

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-cv-migration-'));
});

afterEach(() => {
  db?.close();
  db = undefined;
  rmSync(folder, { recursive: true, force: true });
});

test('migration 0005 keeps legacy archived PDFs and marks them approved', () => {
  const old = join(folder, 'old-migrations');
  mkdirSync(join(old, 'meta'), { recursive: true });
  const journal = JSON.parse(readFileSync(join(current, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const before = journal.entries.slice(0, 5);
  expect(before.at(-1)?.tag).toBe('0004_applications');
  for (const entry of before) copyFileSync(join(current, `${entry.tag}.sql`), join(old, `${entry.tag}.sql`));
  writeFileSync(join(old, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: before }));

  const path = join(folder, 'jobfinder.db');
  db = openDatabase(path);
  runMigrations(db, old);
  db.sqlite.exec(
    "INSERT INTO opportunities (key, details, added) VALUES ('LinkedIn:123', '{}', 1);" +
      "INSERT INTO cv_versions (opportunity, created, photo, pdf) VALUES ('LinkedIn:123', 123456, 1, X'255044462D312E34');",
  );

  runMigrations(db);
  assertSchemaCurrent(db);
  const row = db.sqlite
    .prepare(
      'SELECT id, opportunity, created, photo, pdf, status, method, model, template_version, content, explanation, profile_hash FROM cv_versions',
    )
    .get() as Record<string, unknown>;
  expect(row).toMatchObject({
    opportunity: 'LinkedIn:123',
    created: 123456,
    photo: 1,
    status: 'approved',
    method: 'local',
    model: null,
    template_version: 1,
    content: null,
    explanation: null,
    profile_hash: null,
  });
  expect(Buffer.from(row.pdf as Uint8Array).toString()).toBe('%PDF-1.4');
  expect(db.sqlite.pragma('foreign_key_check')).toEqual([]);
});
