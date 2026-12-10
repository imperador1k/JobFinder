import { expect, test } from 'vitest';
import { healthResponseSchema } from './health.ts';

const valid = {
  status: 'degraded',
  version: '0.0.0',
  database: { ok: true },
  worker: { state: 'never_seen', lastBeatAt: null },
};

test('accepts a valid response', () => {
  expect(healthResponseSchema.parse(valid)).toEqual(valid);
});

test('rejects an unknown worker state', () => {
  const result = healthResponseSchema.safeParse({ ...valid, worker: { state: 'fine', lastBeatAt: null } });
  expect(result.success).toBe(false);
});

test('rejects a heartbeat that is not an ISO date-time', () => {
  const result = healthResponseSchema.safeParse({ ...valid, worker: { state: 'stale', lastBeatAt: 'yesterday' } });
  expect(result.success).toBe(false);
});
