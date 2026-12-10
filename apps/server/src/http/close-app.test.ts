import { once } from 'node:events';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { closeApp } from './close-app.ts';
import { createTestApp, ownerHeaders, type TestApp } from './test-app.ts';

let context: TestApp;
let port: number;
let socket: Socket | undefined;

beforeEach(async () => {
  context = await createTestApp();
  context.app.get('/api/test/slow', async () => {
    await wait(200);
    return { finished: true };
  });
  await context.app.listen({ host: '127.0.0.1', port: 0 });
  port = (context.app.server.address() as AddressInfo).port;
});

afterEach(async () => {
  socket?.destroy();
  await context.close();
});

test.each([
  ['sent nothing', ''],
  ['sent half a request', 'GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n'],
])('does not wait for a connection that %s', async (_name, data) => {
  const accepted = once(context.app.server, 'connection');
  socket = connect({ host: '127.0.0.1', port }).on('error', () => undefined);
  await Promise.all([accepted, once(socket, 'connect')]);
  if (data) socket.write(data);

  const outcome = await Promise.race([closeApp(context.app, 100).then(() => 'closed'), wait(3000, 'still open')]);
  expect(outcome).toBe('closed');
});

test('lets a request in progress finish', async () => {
  const started = once(context.app.server, 'request');
  const response = fetch(`http://127.0.0.1:${port}/api/test/slow`, {
    headers: { 'tailscale-user-login': ownerHeaders['tailscale-user-login'] },
  });
  await started;
  await closeApp(context.app, 3000);
  expect(await (await response).json()).toEqual({ finished: true });
});
