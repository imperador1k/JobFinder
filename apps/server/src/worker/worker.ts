import { dailyDue, discover } from '../modules/discovery/store.ts';
import { backfillAnalysisQueue, processAnalysisBatch } from '../modules/discovery/analysis-queue.ts';
import { setTimeout as wait } from 'node:timers/promises';
import type { Logger } from 'pino';
import type { Database } from '../database/client.ts';
import { recordHeartbeat } from '../database/heartbeats.ts';

export interface WorkerDependencies {
  db: Database;
  logger: Logger;
  signal: AbortSignal;
  intervalMs?: number;
  now?: () => Date;
}

export async function runWorker(deps: WorkerDependencies): Promise<void> {
  const { db, logger, signal, intervalMs = 30_000, now = () => new Date() } = deps;
  backfillAnalysisQueue(db, now().getTime());
  while (!signal.aborted) {
    try {
      recordHeartbeat(db, 'worker', now());
    } catch (error) {
      logger.error({ err: error }, 'Heartbeat failed');
    }
    try {
      const at = now().getTime();
      if (dailyDue(db, at)) await discover(db, at, signal, undefined, true);
    } catch (error) {
      if (!signal.aborted) logger.error({ err: error }, 'Discovery failed');
    }
    try {
      const batch = await processAnalysisBatch(db, () => now().getTime(), signal);
      if (batch.processed) logger.info(batch, 'Opportunity analysis batch completed');
    } catch (error) {
      if (!signal.aborted) logger.error({ err: error }, 'Opportunity analysis batch failed');
    }
    // Rejects only when the signal is aborted, which the loop condition handles.
    await wait(intervalMs, undefined, { signal }).catch(() => undefined);
  }
}
