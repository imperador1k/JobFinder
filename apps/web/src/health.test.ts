import type { HealthResponse } from '@jobfinder/shared';
import { describe, expect, test } from 'vitest';
import { describeHealth, fetchHealth } from './health.ts';

const healthy: HealthResponse = {
  status: 'ok',
  version: '0.1.0',
  database: { ok: true },
  worker: { state: 'running', lastBeatAt: '2026-07-10T06:02:00.000Z' },
};
const broken: HealthResponse = {
  status: 'error',
  version: '0.1.0',
  database: { ok: false },
  worker: { state: 'never_seen', lastBeatAt: null },
};

describe('fetchHealth', () => {
  const answer = (status: number, body: string) => fetchHealth(async () => new Response(body, { status }));

  test.each([
    [200, healthy],
    [503, broken],
  ])('reads a %i response', async (status, health) => {
    expect(await answer(status, JSON.stringify(health))).toEqual({ kind: 'loaded', health });
  });

  test.each([401, 403])('recognises %i as refused access', async (status) => {
    expect(await answer(status, '{"error":{}}')).toEqual({ kind: 'unauthorised' });
  });

  test.each([
    ['a proxy error page', 502, '<html>'],
    ['an unexpected format', 200, '{"status":"fine"}'],
  ])('treats %s as unreachable', async (_name, status, body) => {
    expect(await answer(status, body)).toEqual({ kind: 'unreachable' });
  });

  test('treats a network failure as unreachable', async () => {
    const view = await fetchHealth(async () => {
      throw new TypeError('network');
    });
    expect(view).toEqual({ kind: 'unreachable' });
  });
});

describe('describeHealth', () => {
  const texts = (view: Parameters<typeof describeHealth>[0]) => describeHealth(view).map((row) => row.text);
  const withWorker = (worker: HealthResponse['worker']) => texts({ kind: 'loaded', health: { ...healthy, worker } });

  test('everything running', () => {
    expect(texts({ kind: 'loaded', health: healthy })).toEqual(['Disponível', 'Disponível', 'Em execução']);
  });

  test('a stopped worker, with the time in Lisbon', () => {
    expect(withWorker({ state: 'stale', lastBeatAt: '2026-07-10T06:02:00.000Z' })[2]).toBe(
      'Sem resposta desde 10/07/2026, 07:02',
    );
  });

  test('a stopped worker whose last time is not reliable', () => {
    expect(withWorker({ state: 'stale', lastBeatAt: null })[2]).toBe('Sem resposta');
  });

  test('a worker that never ran', () => {
    expect(withWorker({ state: 'never_seen', lastBeatAt: null })[2]).toBe('Ainda não iniciado');
  });

  test('claims nothing about the worker when the database fails', () => {
    expect(texts({ kind: 'loaded', health: broken })).toEqual(['Disponível', 'Com erro', 'Desconhecido']);
  });

  test('claims nothing about the rest when the server does not answer', () => {
    expect(texts({ kind: 'unreachable' })).toEqual(['Indisponível', 'Desconhecido', 'Desconhecido']);
    expect(texts({ kind: 'unauthorised' })).toEqual(['Acesso recusado', 'Desconhecido', 'Desconhecido']);
  });
});
