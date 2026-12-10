import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  version: z.string(),
  database: z.object({ ok: z.boolean() }),
  worker: z.object({
    state: z.enum(['running', 'stale', 'never_seen']),
    lastBeatAt: z.iso.datetime().nullable(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
