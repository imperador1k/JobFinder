import { dailyDue, discover } from '../modules/discovery/store.ts';
import { processAlertFolder } from '../modules/discovery/alerts.ts';
import { loadHimalayasKey } from '../modules/discovery/himalayas.ts';
import { backfillAnalysisQueue, processAnalysisBatch } from '../modules/discovery/analysis-queue.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import type { Database } from '../database/client.ts';
import { recordHeartbeat } from '../database/heartbeats.ts';
import {
  loadTelegramConfig,
  maybeSendDailyTelegram,
  type TelegramConfigState,
} from '../modules/notifications/telegram.ts';

export interface WorkerDependencies {
  db: Database;
  logger: Logger;
  signal: AbortSignal;
  intervalMs?: number;
  now?: () => Date;
  dataDir?: string;
  telegram?: TelegramConfigState;
}

export async function runWorker(deps: WorkerDependencies): Promise<void> {
  const { db, logger, signal, intervalMs = 30_000, now = () => new Date(), dataDir } = deps;
  const telegram =
    deps.telegram ??
    (dataDir ? await loadTelegramConfig(join(dataDir, 'cv')) : ({ state: 'disabled' } as const));
  if (telegram.state === 'invalid') {
    logger.warn({ reason: telegram.reason }, 'Telegram configuration invalid; notifications disabled');
  }
  const himalayas = dataDir ? await loadHimalayasKey(dataDir) : ({ state: 'disabled' } as const);
  if (himalayas.state === 'invalid') {
    logger.warn({ reason: himalayas.reason }, 'Himalayas configuration invalid; using unkeyed requests');
  }
  const himalayasApiKey = himalayas.state === 'enabled' ? himalayas.apiKey : undefined;
  backfillAnalysisQueue(db, now().getTime());
  while (!signal.aborted) {
    try {
      recordHeartbeat(db, 'worker', now());
    } catch (error) {
      logger.error({ err: error }, 'Heartbeat failed');
    }
    try {
      const at = now().getTime();
      if (dailyDue(db, at)) await discover(db, at, signal, undefined, true, { himalayasApiKey });
    } catch (error) {
      if (!signal.aborted) logger.error({ err: error }, 'Discovery failed');
    }
    if (dataDir && !signal.aborted) {
      try {
        const alerts = await processAlertFolder(db, dataDir, () => now().getTime(), logger, signal);
        if (alerts.files > 0) logger.info(alerts, 'Local alert folder processed');
      } catch (error) {
        if (!signal.aborted) logger.error({ err: error }, 'Local alert folder processing failed');
      }
    }
    try {
      const batch = await processAnalysisBatch(db, () => now().getTime(), signal);
      if (batch.processed) logger.info(batch, 'Opportunity analysis batch completed');
    } catch (error) {
      if (!signal.aborted) logger.error({ err: error }, 'Opportunity analysis batch failed');
    }
    if (telegram.state === 'enabled' && !signal.aborted) {
      try {
        const outcome = await maybeSendDailyTelegram({
          db,
          config: telegram,
          now: now().getTime(),
          dataDir,
          signal,
        });
        if (outcome === 'sent') logger.info('Telegram daily notification sent');
        else if (outcome === 'failed') logger.warn('Telegram daily notification failed');
      } catch {
        if (!signal.aborted) logger.error('Telegram daily notification failed');
      }
    }
    // Rejects only when the signal is aborted, which the loop condition handles.
    await wait(intervalMs, undefined, { signal }).catch(() => undefined);
  }
}
