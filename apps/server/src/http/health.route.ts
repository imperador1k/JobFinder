import type { HealthResponse } from '@jobfinder/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../database/client.ts';
import { readHeartbeat } from '../database/heartbeats.ts';

/** Three missed heartbeats. */
export const WORKER_STALE_AFTER_MS = 90_000;

export function registerHealthRoute(app: FastifyInstance, deps: { db: Database; version: string; now: () => Date }): void {
  app.get('/api/v1/health', async (request, reply): Promise<HealthResponse> => {
    let lastBeat: Date | null;
    try {
      lastBeat = readHeartbeat(deps.db, 'worker');
    } catch (error) {
      request.log.error({ err: error }, 'Health check could not read the database');
      reply.code(503);
      return {
        status: 'error',
        version: deps.version,
        database: { ok: false },
        worker: { state: 'never_seen', lastBeatAt: null },
      };
    }

    const state = workerState(lastBeat, deps.now());
    // Still 200 without a worker: the API itself is available.
    return {
      status: state === 'running' ? 'ok' : 'degraded',
      version: deps.version,
      database: { ok: true },
      worker: { state, lastBeatAt: lastBeat?.toISOString() ?? null },
    };
  });
}

function workerState(lastBeat: Date | null, now: Date): HealthResponse['worker']['state'] {
  if (lastBeat === null) return 'never_seen';
  return now.getTime() - lastBeat.getTime() <= WORKER_STALE_AFTER_MS ? 'running' : 'stale';
}
