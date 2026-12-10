import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

let context: TestApp;

beforeEach(async () => {
  context = await createTestApp();
  context.app.post('/api/test/change', async () => ({ changed: true }));
});
afterEach(() => context.close());

const { host } = ownerHeaders;
const addresses = ['/api/v1/health', '/', '/assets/app.js', '/vagas', '/api/unknown', '/%zz'];

describe.each(addresses)('GET %s', (url) => {
  const get = (headers: Record<string, string>) => context.app.inject({ url, headers });

  test.each([
    ['no identity', { host }],
    ['an empty identity', { host, 'tailscale-user-login': ' ' }],
    ['only a display name', { host, 'tailscale-user-name': 'owner@example.com' }],
    ['another proxy header', { host, 'x-forwarded-user': 'owner@example.com' }],
  ])('rejects %s with 401', async (_name, headers) => {
    const response = await get(headers);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: { code: 'unauthenticated', message: expect.any(String) } });
  });

  test.each([
    ['another login', { ...ownerHeaders, 'tailscale-user-login': 'intruder@example.com' }],
    ['a login that only starts the same', { ...ownerHeaders, 'tailscale-user-login': 'owner@example.com.evil.example' }],
    ['a Funnel request', { ...ownerHeaders, 'tailscale-funnel-request': '?1' }],
    ['an unknown host', { ...ownerHeaders, host: 'evil.example' }],
    ['a host that only starts the same', { ...ownerHeaders, host: 'server.example.ts.net.evil.example' }],
  ])('rejects %s with 403', async (_name, headers) => {
    const response = await get(headers);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: { code: 'forbidden', message: expect.any(String) } });
  });
});

test.each([
  ['the owner', ownerHeaders],
  ['the owner in another letter case', { ...ownerHeaders, 'tailscale-user-login': 'Owner@Example.COM' }],
  ['the owner through 127.0.0.1', { ...ownerHeaders, host: '127.0.0.1:4310' }],
  ['the owner through localhost', { ...ownerHeaders, host: 'localhost:4310' }],
])('accepts %s', async (_name, headers) => {
  expect((await context.app.inject({ url: '/api/v1/health', headers })).statusCode).toBe(200);
});

test('rejects two identity headers even when one is the owner', async () => {
  await context.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = context.app.server.address() as AddressInfo;
  const status = await new Promise((resolve, reject) => {
    request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/v1/health',
        headers: { 'tailscale-user-login': ['owner@example.com', 'intruder@example.com'] },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    )
      .on('error', reject)
      .end();
  });
  expect(status).toBe(403);
});

describe('requests that change data', () => {
  const post = (headers: Record<string, string>) =>
    context.app.inject({ method: 'POST', url: '/api/test/change', headers: { ...ownerHeaders, ...headers } });

  test('are accepted from the application itself', async () => {
    expect((await post({ origin: publicOrigin })).json()).toEqual({ changed: true });
  });

  test.each([
    ['no origin', {}],
    ['another site', { origin: 'https://evil.example' }],
    ['another port on the same server', { origin: 'https://server.example.ts.net' }],
    ['an opaque origin', { origin: 'null' }],
  ])('are rejected with %s', async (_name, headers) => {
    expect((await post(headers as Record<string, string>)).statusCode).toBe(403);
  });
});

test('a rejected login reaches neither the response nor the logs', async () => {
  const response = await context.app.inject({
    url: '/api/v1/health',
    headers: { ...ownerHeaders, 'tailscale-user-login': 'intruder@example.com' },
  });
  expect(response.body).not.toContain('intruder');
  expect(context.logs()).toContain('Request rejected');
  expect(context.logs()).not.toContain('intruder');
});
