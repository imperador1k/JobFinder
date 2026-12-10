import type { Logger } from 'pino';
import { type Config, ConfigError, loadConfig } from './config/config.ts';
import { type Database, openDatabase } from './database/client.ts';
import { assertSchemaCurrent, SchemaVersionError } from './database/migrations.ts';
import { createLogger, type ServiceName } from './logging.ts';

/** 78 (EX_CONFIG) means a person must act first. systemd will be told not to restart on it. */
export function exitCodeFor(error: unknown): 1 | 78 {
  return error instanceof ConfigError || error instanceof SchemaVersionError ? 78 : 1;
}

export function describeStartupError(error: unknown): string {
  if (isPortInUse(error)) return `Port ${error.port} is already in use. Stop the other program or change PORT.`;
  if (!(error instanceof Error)) return String(error);
  // Libraries often wrap the useful message, such as "database or disk is full", in a vague one.
  return error.cause === undefined ? error.message : `${error.message}. Cause: ${describeCause(error.cause)}`;
}

/**
 * The message of a cause is shown only for errors with a code, from the system or SQLite, which describe
 * the problem. Other messages can quote what a library read, such as text that was not valid JSON.
 */
function describeCause(cause: unknown): string {
  if (!(cause instanceof Error)) return 'something that is not an Error';
  const known = 'code' in cause && typeof cause.code === 'string';
  const text = known ? cause.message : cause.constructor.name;
  return cause.cause === undefined ? text : `${text}. Cause: ${describeCause(cause.cause)}`;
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

/** Shared life cycle of every process that uses the database. `main` returns soon after `signal` is aborted. */
export async function runService(name: ServiceName, main: (context: ServiceContext) => Promise<void>): Promise<void> {
  const signal = shutdownSignal();
  let logger = createLogger(name);
  try {
    const config = loadConfig(process.env);
    logger = createLogger(name, config.logLevel);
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
