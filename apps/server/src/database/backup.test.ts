import { expect, test } from 'vitest';
import { copyFile, mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { backup } from './backup.ts';
import { openDatabase } from './client.ts';
import { runMigrations, assertSchemaCurrent } from './migrations.ts';
import { archive, archived } from '../modules/cv/archive.ts';
import { setPreferences, inbox, insert } from '../modules/discovery/store.ts';
import { defaults, emptyDetails } from '@jobfinder/shared';

test('verified snapshots restore live data independently and exclude local secrets', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'jobfinder-backup-'));
  const db = openDatabase(join(folder, 'live.db'));
  try {
    await writeFile(join(folder, '.env.groq'), 'fictional');
    await expect(backup(db, folder)).rejects.toThrow();
    runMigrations(db);
    setPreferences(db, { ...defaults, commute: 22 });
    const ref = { source: 'Net-Empregos' as const, id: '456' };
    const applicationUrl = 'https://www.net-empregos.com/456/linux/';
    insert(db, [{ ...ref, applicationUrl, details: emptyDetails, published: null }], 1000);
    const version = archive(db, ref, false, Buffer.from('%PDF-example'));
    const file = await backup(db, folder);
    expect(await readdir(dirname(file))).toEqual(['jobfinder.db']);
    setPreferences(db, { ...defaults, commute: 45 });
    expect(db.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    const restorePath = join(folder, 'restored.db');
    await copyFile(file, restorePath);
    const restored = openDatabase(restorePath);
    try {
      assertSchemaCurrent(restored);
      expect(inbox(restored).items[0]?.applicationUrl).toEqual(applicationUrl);
      expect(archived(restored, ref, version.id)?.pdf).toEqual(Buffer.from('%PDF-example'));
      expect(inbox(restored).preferences.commute).toBe(22);
      expect(inbox(db).preferences.commute).toBe(45);
    } finally {
      restored.close();
    }
  } finally {
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});
