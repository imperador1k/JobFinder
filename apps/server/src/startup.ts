import { type Logger, pino } from 'pino';
import { type Config, ConfigError, loadConfig } from './config/config.ts';
import { type Database, openDatabase } from './database/client.ts';
import { assertSchemaCurrent, SchemaVersionError } from './database/migrations.ts';

/** 78 (EX_CONFIG) means a person must act first. systemd will be told not to restart on it. */
export function exitCodeFor(error: unknown): 1 | 78 {
  return error instanceof ConfigError || error instanceof SchemaVersionError ? 78 : 1;
}

export function describeStartupError(error: unknown): string {
  if (isPortInUse(error)) return `Port ${error.port} is already in use. Stop the other program or change PORT.`;
  if (!(error instanceof Error)) return String(error);
  // Libraries often wrap the useful message, such as "database or disk is full", in a vague one.
  return error.cause === undefined ? error.message : `${error.message}. Cause: ${describeStartupError(error.cause)}`;
}

function isPortInUse(error: unknown): error is Error & { port: number } {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}

/** Aborted by the first SIGTERM or SIGINT. A second one ends the process at once. */
export function shutdownSignal(): AbortSignal {
  const controller = new AbortController();
  for (const name of ['SIGTERM', 'SIGINT'] as const) process.once(name, () => controller.abort());
  return controller.signal;
}

export interface ServiceContext {
  config: Config;
  db: Database;
  logger: Logger;
  signal: AbortSignal;
}

/** Shared life cycle of the API and the worker. `main` returns once `signal` is aborted. */
export async function runService(name: 'api' | 'worker', main: (context: ServiceContext) => Promise<void>): Promise<void> {
  const signal = shutdownSignal();
  let logger = pino({ name });
  try {
    const config = loadConfig(process.env);
    logger = pino({ name, level: config.logLevel });
    const db = openDatabase(config.databasePath);
    try {
      assertSchemaCurrent(db);
      await main({ config, db, logger, signal });
    } finally {
      db.close();
    }
    logger.info('Stopped');
  } catch (error) {
    const expected = exitCodeFor(error) === 78 || isPortInUse(error);
    logger.fatal(expected ? {} : { err: error }, describeStartupError(error));
    process.exitCode = exitCodeFor(error);
  }
}
