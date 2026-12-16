import { and, eq, lt, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { type Database, writeTransaction } from '../../database/client.ts';
import { sourceSyncs } from '../../database/schema.ts';
import { type JobSource, type ListingBatch, SourceError, type SourceName } from '../sources/source.ts';
import { type SaveOutcome, saveListing } from './save-listing.ts';

/** Longer than a source can take between two pages, with every retry. */
export const INTERRUPTED_AFTER_MS = 15 * 60 * 1000;

export interface ImportDependencies {
  db: Database;
  logger: Logger;
  signal: AbortSignal;
  now?: () => Date;
}

export type ImportResult = Record<SaveOutcome | 'rejected', number> & {
  status: 'completed' | 'failed' | 'already_running';
  error: string | null;
};

/**
 * Imports everything from one source. A problem with the source is recorded and returned, not thrown,
 * so it cannot stop the others. Pages already saved stay saved, and the next import reads all of them again.
 */
export async function importSource(source: JobSource, deps: ImportDependencies): Promise<ImportResult> {
  const { db, logger, signal, now = () => new Date() } = deps;
  const counts = { created: 0, updated: 0, unchanged: 0, rejected: 0 };

  const syncId = beginSync(db, source.name, now());
  if (syncId === null) {
    logger.warn({ source: source.name }, 'Another import of this source is running');
    return { status: 'already_running', error: null, ...counts };
  }

  let error: string | null = null;
  try {
    signal.throwIfAborted();
    // Pages arrive here already downloaded: no transaction is open while waiting for the network.
    for await (const batch of source.fetchAll(signal)) {
      signal.throwIfAborted();
      const saved = saveBatch(db, syncId, batch, now());
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] += saved[key];
    }
    signal.throwIfAborted();
  } catch (reason) {
    error = describeFailure(reason, signal);
    if (!signal.aborted) logger.error({ err: reason, source: source.name }, 'Import failed');
  }

  const finished = writeTransaction(db, () =>
    db.orm.update(sourceSyncs)
      .set({ status: error === null ? 'completed' : 'failed', error, finishedAt: now() })
      .where(isRunning(syncId))
      .run(),
  );
  // A newer import may have taken over even after we saved the final batch.
  if (finished.changes === 0) error = 'interrupted';
  const status = error === null ? 'completed' : 'failed';
  logger.info({ source: source.name, status, error, ...counts }, 'Import finished');
  return { status, error, ...counts };
}

const isRunning = (id: number) => and(eq(sourceSyncs.id, id), eq(sourceSyncs.status, 'running'));

/** Returns null when another import of the same source is active. */
function beginSync(db: Database, source: SourceName, now: Date): number | null {
  return writeTransaction(db, () => {
    const running = and(eq(sourceSyncs.source, source), eq(sourceSyncs.status, 'running'));
    db.orm
      .update(sourceSyncs)
      .set({ status: 'failed', error: 'interrupted', finishedAt: now })
      .where(and(running, lt(sourceSyncs.activeAt, new Date(now.getTime() - INTERRUPTED_AFTER_MS))))
      .run();
    if (db.orm.select().from(sourceSyncs).where(running).get()) return null;
    return db.orm.insert(sourceSyncs).values({ source, status: 'running', startedAt: now, activeAt: now }).returning().get().id;
  });
}

function saveBatch(db: Database, syncId: number, batch: ListingBatch, now: Date): Record<SaveOutcome | 'rejected', number> {
  return writeTransaction(db, () => {
    const saved = { created: 0, updated: 0, unchanged: 0, rejected: batch.rejected };
    for (const listing of batch.listings) saved[saveListing(db, listing, now)]++;

    const { changes } = db.orm
      .update(sourceSyncs)
      .set({
        activeAt: now,
        created: sql`${sourceSyncs.created} + ${saved.created}`,
        updated: sql`${sourceSyncs.updated} + ${saved.updated}`,
        unchanged: sql`${sourceSyncs.unchanged} + ${saved.unchanged}`,
        rejected: sql`${sourceSyncs.rejected} + ${saved.rejected}`,
      })
      .where(isRunning(syncId))
      .run();
    // For example, the computer slept and a newer import took over. Throwing undoes this page.
    if (changes === 0) throw new Error('This import was replaced by a newer one');
    return saved;
  });
}

function describeFailure(reason: unknown, signal: AbortSignal): string {
  if (signal.aborted) return 'interrupted';
  if (reason instanceof SourceError) return `${reason.kind}: ${reason.message}`;
  return 'internal: see the log';
}
