import { afterEach, beforeEach, test, expect, vi } from 'vitest';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';
import { inbox } from '../modules/discovery/store.ts';
import { mergeHints } from '../modules/discovery/analyse.ts';
import { emptyDetails } from '@jobfinder/shared';

let t: TestApp;
const headers = { ...ownerHeaders, origin: publicOrigin };
const ref = { source: 'Cloudflare', id: '123' };
const request = { method: 'POST' as const, url: '/api/v1/discovery/analyse', headers, payload: ref };
beforeEach(async () => {
  t = await createTestApp();
  await t.app.inject({
    ...request,
    url: '/api/v1/discovery/links',
    payload: [ref, { source: 'Devoteam', id: '124' }],
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await t.close();
});
test('only existing, authenticated job references can request a supported provider', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect((await t.app.inject({ ...request, headers: {} })).statusCode).toBe(401);
  expect((await t.app.inject({ ...request, headers: ownerHeaders })).statusCode).toBe(403);
  for (const payload of [
    { ...ref, url: 'https://example.org' },
    { ...ref, source: 'LinkedIn' },
    { ...ref, source: 'itjobs' },
    { ...ref, id: '../1' },
  ])
    expect((await t.app.inject({ ...request, payload })).statusCode).toBe(400);
  expect((await t.app.inject({ ...request, payload: { ...ref, id: '999' } })).statusCode).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
test('returns only structured suggestions and never changes the score or retains source text', async () => {
  const before = inbox(t.db);
  const fetch = vi.fn(async () =>
    Response.json({
      id: 123,
      content: '&lt;p&gt;private@example.org&lt;/p&gt;Linux and Docker. 2 years of experience.',
    }),
  );
  vi.stubGlobal('fetch', fetch);
  const res = await t.app.inject(request);
  expect(res.statusCode).toBe(200);
  expect(fetch).toHaveBeenCalledWith(
    'https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs/123',
    expect.objectContaining({ redirect: 'error' }),
  );
  expect(res.json().skills).toContainEqual(expect.objectContaining({ code: 'LINUX' }));
  expect(res.json().experience.min).toBe(2);
  expect(inbox(t.db)).toEqual(before);
  expect(t.logs() + res.body + t.db.sqlite.serialize().toString()).not.toContain('private@example.org');
});
test('reads qualifications from SmartRecruiters and omits company text', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      id: '124',
      jobAd: { sections: { companyDescription: { text: 'Terraform' }, qualifications: { text: 'Linux' } } },
    }),
  );
  const res = await t.app.inject({ ...request, payload: { source: 'Devoteam', id: '124' } });
  expect(res.json().skills).toEqual([expect.objectContaining({ code: 'LINUX' })]);
});
test('merges only fixed hints into a new vacancy and preserves explicit title facts', () => {
  const details = mergeHints(
    { ...emptyDetails, model: 'hybrid', skills: ['LINUX'], yearsRequired: null },
    {
      skills: [
        { code: 'LINUX', requirement: 'REQUIRED' },
        { code: 'DOCKER', requirement: 'PREFERRED' },
      ],
      experience: { min: 2, max: null },
      experienceRequirements: [],
      conditions: ['SHIFT_WORK'],
      models: ['REMOTE'],
    },
  );
  expect(details).toMatchObject({
    model: 'hybrid',
    skills: ['DOCKER', 'LINUX'],
    yearsRequired: 2,
    hours: 'rotating',
  });
});
test('invalid upstream responses never escape to the logger or client', async () => {
  for (const value of [
    Response.json({ id: 555, content: 'private@example.org' }),
    new Response('private@example.org'),
    new Response('private@example.org', { status: 403 }),
    new Response('a'.repeat(1000001)),
  ]) {
    vi.stubGlobal('fetch', async () => value);
    const res = await t.app.inject(request);
    expect(res.statusCode).toBe(502);
    expect(res.body + t.logs()).not.toContain('private@example.org');
  }
});

test('analyse-item runs the local queue for one job and retains only controlled facts', async () => {
  const marker = 'private@example.org';
  const description = [
    'Requisitos:',
    '- Experiência mínima de 5 anos em suporte técnico Linux.',
    'Regime remoto em Portugal.',
    'A equipa trabalha em conjunto com as áreas de operações e desenvolvimento para manter serviços estáveis e bem documentados.',
    'Valorizamos formação contínua, acompanhamento próximo e boas práticas de documentação para todos os colegas.',
    'Contacto ' + marker,
  ].join('\n');
  const fetch = vi.fn(async () => Response.json({ id: 123, content: description }));
  vi.stubGlobal('fetch', fetch);
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/discovery/analyse-item',
    headers,
    payload: { ref },
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ processed: 1, analysed: 1 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    'https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs/123',
    expect.objectContaining({ redirect: 'error' }),
  );
  const data = inbox(t.db);
  const updated = data.items.find((item) => item.source === 'Cloudflare' && item.id === '123');
  expect(updated?.analysis?.status).toBe('analysed');
  expect(updated?.details.yearsRequired).toBe(5);
  expect(updated?.details.experienceRequirements).toContainEqual(
    expect.objectContaining({ requirement: 'REQUIRED', min: 5 }),
  );
  expect(updated?.match.status).toBe('excluded');
  expect(data.items.find((item) => item.source === 'Devoteam')?.analysis?.status).toBe('pending');
  expect(res.body + t.logs() + t.db.sqlite.serialize().toString()).not.toContain(marker);
  expect(JSON.stringify(data)).not.toContain('A equipa trabalha em conjunto');
});

test('analyse-item rejects unauthenticated, unsupported, malformed and unknown requests', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const post = (payload: unknown, extraHeaders: Record<string, string> = headers) =>
    t.app.inject({ method: 'POST', url: '/api/v1/discovery/analyse-item', headers: extraHeaders, payload: payload as never });
  expect((await post({ ref }, {})).statusCode).toBe(401);
  expect((await post({ ref }, ownerHeaders)).statusCode).toBe(403);
  for (const payload of [
    { ref: { ...ref, source: 'LinkedIn' } },
    { ref: { ...ref, source: 'itjobs' } },
    { ref, extra: true },
    ref,
  ])
    expect((await post(payload)).statusCode).toBe(400);
  expect((await post({ ref: { ...ref, id: '999' } })).statusCode).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
