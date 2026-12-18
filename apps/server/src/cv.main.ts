import { archive } from './modules/cv/archive.ts';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from './config/config.ts';
import { openDatabase } from './database/client.ts';
import { assertSchemaCurrent } from './database/migrations.ts';
import { inbox, keyOf } from './modules/discovery/store.ts';
import { renderPdf, Overflow } from './modules/cv/render.ts';

async function generate() {
  const [key, flag, ...extra] = process.argv.slice(2);
  if (!key || extra.length || (flag && flag !== '--photo')) throw Error();
  const { databasePath, dataDir } = loadConfig(process.env);
  const folder = join(dataDir, 'cv');
  const db = openDatabase(databasePath);
  try {
    assertSchemaCurrent(db);
    const item = inbox(db).items.find((o) => keyOf(o) === key);

    if (!item) throw Error();
    const pdf = await renderPdf(folder, item, Boolean(flag));
    const version = archive(db, item, Boolean(flag), pdf);
    const base = 'CV-' + item.source + '-' + item.id + '-v' + version.id + (flag ? '-photo' : '');
    await writeFile(join(folder, base + '.pdf'), pdf, { mode: 0o600 });
    console.log('Created ' + base + '.pdf in the local cv directory. Review before submitting.');
  } finally {
    db.close();
  }
}
generate().catch((err) => {
  if (err instanceof Overflow) {
    console.error('CV exceeds one A4 page. Shorten the approved wording and try again.');
    process.exitCode = 1;
    return;
  }
  console.error(
    'Check the local profile, vacancy reference and Chromium installation. Usage: npm run cv -- SOURCE:ID [--photo]',
  );
  process.exitCode = 1;
});
