import type { HealthResponse } from '@jobfinder/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../database/client.ts';
import { readHeartbeat } from '../database/heartbeats.ts';

/** Three missed heartbeats. */
export const WORKER_STALE_AFTER_MS = 90_000;

/** The API and the worker share one clock, so only a small correction of it explains a later time. */
export const CLOCK_TOLERANCE_MS = 5_000;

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

    const worker = describeWorker(lastBeat, deps.now());
    // Still 200 without a worker: the API itself is available.
    return {
      status: worker.state === 'running' ? 'ok' : 'degraded',
      version: deps.version,
      database: { ok: true },
      worker,
    };
  });
}

function describeWorker(lastBeat: Date | null, now: Date): HealthResponse['worker'] {
  if (lastBeat === null) return { state: 'never_seen', lastBeatAt: null };
  const age = now.getTime() - lastBeat.getTime();
  // An unreadable or future time does not show when the worker was last alive. A live one soon replaces it.
  if (Number.isNaN(age) || age < -CLOCK_TOLERANCE_MS) return { state: 'stale', lastBeatAt: null };
  return { state: age <= WORKER_STALE_AFTER_MS ? 'running' : 'stale', lastBeatAt: lastBeat.toISOString() };
}
