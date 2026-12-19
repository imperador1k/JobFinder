import { registerProfile } from './profile.route.ts';
import { registerCv } from './cv.route.ts';
import { registerCvStructured } from './cv.structured.route.ts';
import { registerDiscovery } from './discovery.route.ts';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../database/client.ts';
import { type AccessRules, createAccessCheck } from './access-control.ts';
import { registerHealthRoute } from './health.route.ts';
import { sendError } from './send-error.ts';

export interface AppDependencies extends AccessRules {
  dataDir: string;
  db: Database;
  version: string;
  now?: () => Date;
  /** Folder with the built web page. Without it, only the API is served. */
  webRoot?: string;
  logger?: FastifyBaseLogger;
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { db, version, webRoot, logger, now = () => new Date() } = deps;
  const rejectUnlessAllowed = createAccessCheck(deps);

  const app: FastifyInstance = Fastify({
    ...(logger ? { loggerInstance: logger } : {}),
    bodyLimit: 1024 * 1024,
    // Fastify answers malformed addresses before any hook runs, so they need the same check here.
    frameworkErrors: (_error, request, reply) => {
      if (rejectUnlessAllowed(request, reply)) return;
      sendError(reply, 400, 'invalid_request', 'The address is not valid.');
    },
  });

  // First, so that it covers every route, the web page and unknown addresses.
  app.addHook('onRequest', async (request, reply) => {
    if (rejectUnlessAllowed(request, reply)) return reply;
    if (isApi(request.url)) reply.header('cache-control', 'no-store');
  });

  app.setValidatorCompiler<z.ZodType>(({ schema }) => (data) => {
    const result = schema.safeParse(data);
    return result.success ? { value: result.data } : { error: result.error };
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof z.ZodError && error.validationContext) {
      const problems = error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
      return sendError(reply, 400, 'invalid_request', problems.join('; '));
    }
    if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
      return sendError(reply, error.statusCode, 'invalid_request', error.message);
    }
    request.log.error({ err: error }, 'Request failed');
    return sendError(reply, 500, 'internal_error', 'Something went wrong. The server log has the details.');
  });

  if (webRoot) await app.register(fastifyStatic, { root: webRoot });

  app.setNotFoundHandler((request, reply) => {
    const wantsPage = request.method === 'GET' && request.headers.accept?.includes('text/html');
    if (webRoot && wantsPage && !isApi(request.url)) return reply.sendFile('index.html');
    return sendError(reply, 404, 'not_found', 'This address does not exist.');
  });

  registerDiscovery(app, db, now, deps.dataDir);
  registerProfile(app, deps.dataDir);
  registerCv(app, db, deps.dataDir);
  registerCvStructured(app, db, deps.dataDir);
  registerHealthRoute(app, { db, version, now });
  return app;
}

function isApi(url: string): boolean {
  return /^\/api(?:[/?]|$)/.test(url);
}
