// Starts the compiled entry points as real processes. `npm test` compiles them first.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { type AddressInfo, connect, createServer, type Server } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { healthResponseSchema } from '@jobfinder/shared';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface Running {
  child: ChildProcess;
  output: () => string;
  exitCode: Promise<number | null>;
}

const WAIT = { timeout: 10_000, interval: 50 };
let folder: string;
let port: number;
let started: Running[];

function start(entry: 'api' | 'worker' | 'migrate', env: Record<string, string> = {}): Running {
  const child = spawn(process.execPath, [resolve(import.meta.dirname, `../dist/${entry}.main.js`)], {
    cwd: folder,
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: 'test', DATA_DIR: join(folder, 'data'), PORT: String(port), ...env },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const exitCode = once(child, 'close').then(([code]) => code as number | null);
  const running = { child, output: () => output, exitCode };
  started.push(running);
  return running;
}

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

async function health() {
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
    headers: { 'tailscale-user-login': 'developer@localhost' },
  });
  return { statusCode: response.status, ...healthResponseSchema.parse(await response.json()) };
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-processes-'));
  started = [];
  const server = createServer();
  port = await listen(server);
  server.close();
  await once(server, 'close');
});

afterEach(async () => {
  for (const { child, exitCode } of started) {
    child.kill('SIGKILL');
    await exitCode;
  }
  rmSync(folder, { recursive: true, force: true });
});

describe('with a migrated database', { timeout: 30_000 }, () => {
  beforeEach(async () => {
    expect(await start('migrate').exitCode).toBe(0);
  });

  test('the API stays available after the worker is killed', async () => {
    start('api');
    const worker = start('worker');
    await vi.waitFor(async () => expect(await health()).toMatchObject({ statusCode: 200, status: 'ok' }), WAIT);

    worker.child.kill('SIGKILL');
    await worker.exitCode;
    expect(await health()).toMatchObject({ statusCode: 200, database: { ok: true } });
  });

  test('the worker runs without the API', async () => {
    const worker = start('worker');
    await vi.waitFor(() => expect(worker.output()).toContain('Worker started'), WAIT);
    expect(worker.child.exitCode).toBeNull();
  });

  const otherAddress = Object.values(networkInterfaces())
    .flat()
    .find((address) => address?.family === 'IPv4' && !address.internal)?.address;

  test.skipIf(!otherAddress)('the API cannot be reached through the network address of this machine', async () => {
    start('api', { HOST: '0.0.0.0' });
    await vi.waitFor(health, WAIT);

    const socket = connect({ host: otherAddress, port, timeout: 5000 });
    const outcome = await Promise.race(
      ['connect', 'timeout', 'error'].map((event) => new Promise((done) => socket.once(event, () => done(event)))),
    );
    socket.on('error', () => undefined).destroy();
    expect(outcome).not.toBe('connect');
  });

  test('an occupied port is explained without a stack trace', async () => {
    const blocker = createServer();
    const occupied = await listen(blocker);
    const api = start('api', { PORT: String(occupied) });
    expect(await api.exitCode).toBe(1);
    expect(api.output()).toContain(`Port ${occupied} is already in use`);
    expect(api.output()).not.toContain('    at ');
    blocker.close();
  });

  // Windows cannot deliver SIGTERM; it ends the process at once.
  test.skipIf(process.platform === 'win32').each(['api', 'worker'] as const)('%s stops cleanly on SIGTERM', async (entry) => {
    const running = start(entry);
    await vi.waitFor(() => expect(running.output()).toMatch(/started/i), WAIT);
    const before = performance.now();
    running.child.kill('SIGTERM');
    expect(await running.exitCode).toBe(0);
    expect(performance.now() - before).toBeLessThan(5000);
    expect(running.output()).toContain('Stopped');
  });

  test.skipIf(process.platform === 'win32')('the API stops on SIGTERM even if a silent connection is open', async () => {
    const api = start('api');
    await vi.waitFor(health, WAIT);
    const socket = connect({ host: '127.0.0.1', port }).on('error', () => undefined);
    await once(socket, 'connect');
    api.child.kill('SIGTERM');
    expect(await api.exitCode).toBe(0);
    expect(api.output()).toContain('Stopped');
    socket.destroy();
  });
});

test('two migration commands at once do not damage the database', { timeout: 30_000 }, async () => {
  const [first, second] = [start('migrate'), start('migrate')];
  expect([await first.exitCode, await second.exitCode], first.output() + second.output()).toEqual([0, 0]);
  expect(await start('migrate').exitCode).toBe(0);
});

describe.each(['api', 'worker'] as const)('%s refuses to start', { timeout: 30_000 }, (entry) => {
  test('on a database that was not migrated', async () => {
    const running = start(entry);
    expect(await running.exitCode).toBe(78);
    expect(running.output()).toContain('npm run db:migrate');
  });

  test('with invalid configuration, without repeating the value', async () => {
    const running = start(entry, { PORT: 'hunter2' });
    expect(await running.exitCode).toBe(78);
    expect(running.output()).toContain('PORT');
    expect(running.output()).not.toContain('hunter2');
  });
});
