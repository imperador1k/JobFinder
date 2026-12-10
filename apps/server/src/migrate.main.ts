import { loadConfig } from './config/config.ts';
import { openDatabase } from './database/client.ts';
import { assertSchemaCurrent, runMigrations } from './database/migrations.ts';
import { describeStartupError, exitCodeFor } from './startup.ts';

try {
  const db = openDatabase(loadConfig(process.env).databasePath);
  try {
    runMigrations(db);
    assertSchemaCurrent(db);
  } finally {
    db.close();
  }
  console.log('Database is up to date.');
} catch (error) {
  console.error(`Migration failed. ${describeStartupError(error)}`);
  process.exitCode = exitCodeFor(error);
}
