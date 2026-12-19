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
