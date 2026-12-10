import { ConfigError, loadItJobsKey } from './config/config.ts';
import { importSource } from './modules/ingestion/import-source.ts';
import { createItJobsClient } from './modules/sources/itjobs/client.ts';
import { PAUSED_MESSAGE, REAL_LISTINGS_PAUSED } from './modules/sources/itjobs/permission.ts';
import { createItJobsSource } from './modules/sources/itjobs/source.ts';
import { exitCodeFor, runService } from './startup.ts';

if (REAL_LISTINGS_PAUSED) {
  // Before reading the key or opening the database: nothing happens at all.
  console.error(PAUSED_MESSAGE);
  process.exitCode = exitCodeFor(new ConfigError(PAUSED_MESSAGE));
} else {
  await runService('import', async ({ db, logger, signal }) => {
    const client = createItJobsClient({ apiKey: loadItJobsKey(process.env) });
    const { status } = await importSource(createItJobsSource(client, logger), { db, logger, signal });
    if (status !== 'completed') process.exitCode = 1;
  });
}
