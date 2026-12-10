import { resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { type Database, writeTransaction } from './client.ts';

// The same relative path works from src/database and dist/database.
const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');

export class SchemaVersionError extends Error {
  override name = 'SchemaVersionError';
  readonly reason: 'outdated' | 'newer';

  constructor(reason: 'outdated' | 'newer') {
    super(
      reason === 'outdated'
        ? 'The database needs migrating. Stop JobFinder and run: npm run db:migrate'
        : 'The database was created by a newer version of JobFinder. Install that version or restore an older backup.',
    );
    this.reason = reason;
  }
}

/**
 * Applies every pending migration, or none. Only the migration command calls this; the API and the
 * worker only check the version.
 *
 * It replaces Drizzle's own migrator, which commits before references can be checked, and keeps the
 * same files and the same __drizzle_migrations table.
 */
export function runMigrations(db: Database, migrationsFolder = MIGRATIONS_FOLDER): void {
  const migrations = readMigrationFiles({ migrationsFolder });

  // SQLite changes many tables by rebuilding them. With foreign keys on, dropping the old table
  // would delete the rows that reference it. The setting cannot change inside a transaction.
  db.sqlite.pragma('foreign_keys = OFF');
  try {
    writeTransaction(db, () => {
      db.sqlite.exec(
        'CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)',
      );
      const record = db.sqlite.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)');
      const applied = lastAppliedMigration(db);

      for (const migration of migrations.filter(({ folderMillis }) => folderMillis > applied)) {
        for (const statement of migration.sql) db.sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }

      const broken = db.sqlite.pragma('foreign_key_check') as unknown[];
      if (broken.length > 0) {
        // The code lets startup errors show this message, as they show those of SQLite.
        const message = `It would leave ${broken.length} broken foreign key reference(s)`;
        throw Object.assign(new Error(message), { code: 'FOREIGN_KEY_CHECK' });
      }
    });
  } catch (error) {
    throw new Error('The database was left unchanged', { cause: error });
  } finally {
    db.sqlite.pragma('foreign_keys = ON');
  }
}

export function assertSchemaCurrent(db: Database): void {
  const expected = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).at(-1)?.folderMillis ?? 0;
  const applied = lastAppliedMigration(db);
  if (applied < expected) throw new SchemaVersionError('outdated');
  if (applied > expected) throw new SchemaVersionError('newer');
}

function lastAppliedMigration(db: Database): number {
  const table = db.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'").get();
  if (!table) return 0;
  return Number(db.sqlite.prepare('SELECT max(created_at) FROM __drizzle_migrations').pluck().get() ?? 0);
}
