import { healthResponseSchema } from '@jobfinder/shared';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { recordHeartbeat } from '../database/heartbeats.ts';
import { createTestApp, now, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

let context: TestApp;

beforeEach(async () => {
  context = await createTestApp();
});
afterEach(() => context.close());

const get = (url: string, headers: Record<string, string> = {}) =>
  context.app.inject({ url, headers: { ...ownerHeaders, ...headers } });

describe('health', () => {
  async function health() {
    const response = await get('/api/v1/health');
    return { statusCode: response.statusCode, ...healthResponseSchema.parse(response.json()) };
  }
  const beat = (millisecondsAgo: number) => recordHeartbeat(context.db, 'worker', new Date(now.getTime() - millisecondsAgo));

  test('is degraded but available before the worker ever runs', async () => {
    expect(await health()).toEqual({
      statusCode: 200,
      status: 'degraded',
      version: '1.2.3',
      database: { ok: true },
      worker: { state: 'never_seen', lastBeatAt: null },
    });
  });

  test('is ok with a heartbeat up to 90 seconds old', async () => {
    beat(90_000);
    expect(await health()).toMatchObject({
      statusCode: 200,
      status: 'ok',
      worker: { state: 'running', lastBeatAt: '2026-12-10T06:58:30.000Z' },
    });
  });

  test('stays available and reports a stale worker after that', async () => {
    beat(90_001);
    expect(await health()).toMatchObject({ statusCode: 200, status: 'degraded', worker: { state: 'stale' } });
  });

  test('accepts a small clock correction', async () => {
    beat(-5_000);
    expect(await health()).toMatchObject({ status: 'ok', worker: { state: 'running' } });
  });

  test.each([5_001, 24 * 60 * 60 * 1000])('does not trust a heartbeat %i ms in the future', async (ahead) => {
    beat(-ahead);
    expect(await health()).toMatchObject({
      statusCode: 200,
      status: 'degraded',
      worker: { state: 'stale', lastBeatAt: null },
    });
  });

  test.each(["'not a time'", '9000000000000000'])('does not trust the invalid heartbeat %s', async (value) => {
    context.db.sqlite.exec(`INSERT INTO process_heartbeats (name, beat_at) VALUES ('worker', ${value})`);
    expect(await health()).toMatchObject({
      statusCode: 200,
      status: 'degraded',
      database: { ok: true },
      worker: { state: 'stale', lastBeatAt: null },
    });
  });

  test('returns 503 when the database cannot be read', async () => {
    context.db.close();
    expect(await health()).toMatchObject({
      statusCode: 503,
      status: 'error',
      database: { ok: false },
      worker: { state: 'never_seen', lastBeatAt: null },
    });
  });

  test('is never cached', async () => {
    expect((await get('/api/v1/health')).headers['cache-control']).toBe('no-store');
  });
});

describe('web page', () => {
  test('is served for its own addresses', async () => {
    for (const url of ['/', '/vagas']) {
      const response = await get(url, { accept: 'text/html,*/*' });
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('JobFinder page');
    }
  });

  test('never replaces a missing API route or a missing asset', async () => {
    for (const [url, accept] of [
      ['/api/v1/nope', 'text/html'],
      ['/api', 'text/html'],
      ['/assets/old.js', '*/*'],
    ] as const) {
      const response = await get(url, { accept });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: { code: 'not_found', message: expect.any(String) } });
    }
  });
});

describe('errors', () => {
  test('hide internal details from the response but log them', async () => {
    context.app.get('/api/test/fail', async () => {
      throw new Error('secret detail');
    });
    const response = await get('/api/test/fail');
    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('internal_error');
    expect(response.body).not.toContain('secret detail');
    expect(context.logs()).toContain('secret detail');
  });

  test('Zod schemas validate and convert input', async () => {
    const querystring = z.object({ limit: z.coerce.number().int() });
    context.app.get('/api/test/query', { schema: { querystring } }, async (request) => request.query);
    expect((await get('/api/test/query?limit=5')).json()).toEqual({ limit: 5 });

    const invalid = await get('/api/test/query?limit=many');
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('invalid_request');
    expect(invalid.json().error.message).toContain('limit');
  });

  test('malformed JSON is the caller’s error', async () => {
    context.app.post('/api/test/body', async () => 'ok');
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/test/body',
      headers: { ...ownerHeaders, origin: publicOrigin, 'content-type': 'application/json' },
      payload: '{',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('invalid_request');
  });
});

test('sends no CORS permission', async () => {
  const response = await get('/api/v1/health', { origin: 'https://evil.example' });
  expect(response.headers).not.toHaveProperty('access-control-allow-origin');
});
