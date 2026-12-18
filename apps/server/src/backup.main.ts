import { access } from 'node:fs/promises';
import { join, basename, dirname } from 'node:path';
import { loadConfig } from './config/config.ts';
import { backup } from './database/backup.ts';
import { openDatabase } from './database/client.ts';

try {
  const { databasePath, dataDir } = loadConfig(process.env);
  await access(databasePath);
  const db = openDatabase(databasePath);
  try {
    const path = await backup(db, join(dataDir, 'backups'));
    console.log(
      'Cópia SQLite verificada em backups/' + basename(dirname(path)) + '/jobfinder.db no diretório de dados.',
    );
  } finally {
    db.close();
  }
} catch {
  console.error('Não foi possível verificar a cópia. Confirma a base de dados, as migrações e as permissões.');
  process.exitCode = 1;
}
