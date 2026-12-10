// Contacts the real ITJobs API. It is not part of the tests and does not use the database.
import { loadItJobsKey } from './config/config.ts';
import { createItJobsClient } from './modules/sources/itjobs/client.ts';
import { inspectItJobs } from './modules/sources/itjobs/inspect.ts';
import { REAL_LISTINGS_PAUSED } from './modules/sources/itjobs/permission.ts';
import { describeStartupError, exitCodeFor, shutdownSignal } from './startup.ts';

try {
  const client = createItJobsClient({ apiKey: loadItJobsKey(process.env) });
  console.log(
    REAL_LISTINGS_PAUSED
      ? 'Checking the key with the list of places. Real listings are paused, so none is requested...'
      : 'Checking the key, then reading one listing...',
  );
  console.log(JSON.stringify(await inspectItJobs(client, shutdownSignal(), { readListing: !REAL_LISTINGS_PAUSED }), null, 2));
} catch (error) {
  console.error(`Check failed. ${describeStartupError(error)}`);
  process.exitCode = exitCodeFor(error);
}
