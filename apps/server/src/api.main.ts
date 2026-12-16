import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './http/app.ts';
import { closeApp } from './http/close-app.ts';
import { runService } from './startup.ts';

/** Fixed on purpose: authentication relies on Tailscale Serve being the only way in. */
const LISTEN_ADDRESS = '127.0.0.1';

const packageFile = resolve(import.meta.dirname, '../package.json');
const webRoot = resolve(import.meta.dirname, '../../web/dist');

await runService('api', async ({ config, db, logger, signal }) => {
  const { version } = JSON.parse(readFileSync(packageFile, 'utf8')) as { version: string };
  const app = await buildApp({
    dataDir: config.dataDir,
    db,
    version,
    allowedLogin: config.allowedLogin,
    publicOrigin: config.publicOrigin,
    webRoot: existsSync(webRoot) ? webRoot : undefined,
    logger,
  });

  await app.listen({ host: LISTEN_ADDRESS, port: config.port });
  logger.info('API started');
  if (!signal.aborted) await once(signal, 'abort');
  await closeApp(app);
});
