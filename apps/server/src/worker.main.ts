import { runService } from './startup.ts';
import { runWorker } from './worker/worker.ts';

await runService('worker', async ({ config, db, logger, signal }) => {
  logger.info('Worker started');
  await runWorker({ db, logger, signal, dataDir: config.dataDir });
});
