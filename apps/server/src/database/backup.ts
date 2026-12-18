import { mkdir, mkdtemp, rename } from 'node:fs/promises';
import { join } from 'node:path';
import Sqlite from 'better-sqlite3';
import { assertSchemaCurrent } from './migrations.ts';
import type { Database } from './client.ts';

export async function backup(db: Database, root: string) {
  assertSchemaCurrent(db);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(root, new Date().toISOString().replaceAll(':', '-') + '-'));
  const temp = join(dir, 'incomplete.db');
  const target = join(dir, 'jobfinder.db');
  await db.sqlite.backup(temp);
  const check = new Sqlite(temp, { fileMustExist: true });
  try {
    // Only the snapshot switches away from WAL. It must travel as a single file.
    if (check.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') throw Error();
    if (
      check.pragma('integrity_check', { simple: true }) !== 'ok' ||
      check.prepare('PRAGMA foreign_key_check').all().length
    )
      throw Error();
  } finally {
    check.close();
  }
  await rename(temp, target);
  return target;
}
