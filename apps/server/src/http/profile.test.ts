import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

let t: TestApp;
const headers = { ...ownerHeaders, origin: publicOrigin };
const profile = {
  version: 2,
  personal: {
    fullName: 'Example Person',
    email: 'example@example.org',
    location: 'Lisboa',
    github: 'example',
    linkedin: 'example',
  },
  headlines: [{ id: 'headline-1', title: 'Junior Linux Administrator', tags: ['LINUX'] }],
  summaries: [],
  skills: [],
  projects: [],
  experience: [],
  education: [],
  languages: [],
};
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(() => t.close());

test('saves and reads structured profile and validates helpful errors', async () => {
  const save = { method: 'PUT' as const, url: '/api/v1/profile', headers, payload: profile };
  const saved = await t.app.inject(save);
  expect(saved.statusCode).toBe(200);
  const read = await t.app.inject({ method: 'GET', url: '/api/v1/profile', headers });
  expect(read.json()).toEqual({ profile });
  const unknown = await t.app.inject({ ...save, payload: { ...profile, extra: true } });
  expect(unknown.statusCode).toBe(400);
  expect(unknown.json().error.message).toMatch(/extra|Unrecognized|invalid/i);
  const invalid = await t.app.inject({
    ...save,
    payload: { ...profile, personal: { ...profile.personal, email: 'not-an-email' } },
  });
  expect(invalid.statusCode).toBe(400);
  expect(invalid.body).not.toContain('example@example.org');
  expect(t.logs()).not.toContain('example@example.org');
});

test('stores and removes a private JPEG photo with validation', async () => {
  const get = await t.app.inject({ method: 'GET', url: '/api/v1/profile/photo', headers });
  expect(get.json()).toEqual({ exists: false });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]);
  const put = await t.app.inject({
    method: 'PUT',
    url: '/api/v1/profile/photo',
    headers,
    payload: { data: jpeg.toString('base64') },
  });
  expect(put.statusCode).toBe(200);
  expect(
    (await t.app.inject({ method: 'GET', url: '/api/v1/profile/photo', headers })).json(),
  ).toEqual({ exists: true });
  const bad = await t.app.inject({
    method: 'PUT',
    url: '/api/v1/profile/photo',
    headers,
    payload: { data: Buffer.from('not a jpeg').toString('base64') },
  });
  expect(bad.statusCode).toBe(400);
  const removed = await t.app.inject({ method: 'DELETE', url: '/api/v1/profile/photo', headers });
  expect(removed.statusCode).toBe(200);
  expect(
    (await t.app.inject({ method: 'GET', url: '/api/v1/profile/photo', headers })).json(),
  ).toEqual({ exists: false });
  expect((await t.app.inject({ method: 'GET', url: '/api/v1/profile/photo', headers: {} })).statusCode).toBe(401);
});

test('reads a legacy profile with pasted profile URLs without losing data', async () => {
  const legacy = {
    name: 'Example Person',
    location: 'Lisboa',
    email: 'example@example.org',
    github: 'https://github.com/example',
    linkedin: 'https://www.linkedin.com/in/example/',
    education: 'BSc Computer Science',
    languages: 'Portuguese (native), English (B2)',
    headlines: [{ title: 'Junior Linux Administrator', summary: 'Support and homelab.', tags: ['LINUX'] }],
    skills: [{ group: 'Systems', text: 'Linux', tags: ['LINUX'] }],
    projects: [{ name: 'Homelab', stack: 'Linux', bullets: ['Self-hosted services'], tags: ['LINUX'] }],
    freelance: 'None',
  };
  mkdirSync(join(t.dataDir, 'cv'), { recursive: true, mode: 0o700 });
  writeFileSync(join(t.dataDir, 'cv', 'profile.json'), JSON.stringify(legacy));
  const read = await t.app.inject({ method: 'GET', url: '/api/v1/profile', headers });
  expect(read.statusCode).toBe(200);
  expect(read.json()).toEqual({
    profile: { ...legacy, github: 'example', linkedin: 'example' },
  });
  const strictPut = await t.app.inject({
    method: 'PUT',
    url: '/api/v1/profile',
    headers,
    payload: legacy,
  });
  expect(strictPut.statusCode).toBe(400);
});
