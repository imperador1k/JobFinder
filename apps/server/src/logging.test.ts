import { once } from 'node:events';
import { type AddressInfo, connect } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { createTestApp, type TestApp } from './http/test-app.ts';
import { createLogger, LOG_LEVELS } from './logging.ts';

const identity = 'canary.identity@example.com';

/** Node logs raw bytes as a list of numbers, so looking for the text alone would miss them. */
function expectNoIdentity(logs: string): void {
  const bytes = Buffer.from('canary.identity');
  for (const form of [bytes.toString(), [...bytes].join(','), bytes.toString('hex'), bytes.toString('base64').slice(0, 16)]) {
    expect(logs.toLowerCase()).not.toContain(form.toLowerCase());
  }
}

describe('malformed requests', () => {
  let context: TestApp | undefined;
  afterEach(async () => {
    await context?.close();
    context = undefined;
  });

  const start = `GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1\r\nTailscale-User-Login: ${identity}\r\n`;
  const requests = {
    'a broken header': `${start}broken header\r\n\r\n`,
    'an unknown method': `${start.replace('GET', 'BREW')}\r\n`,
    'a header that is too long': `${start}X-Long: ${'a'.repeat(20_000)}\r\n\r\n`,
    'a broken body': `${start.replace('GET', 'POST')}Transfer-Encoding: chunked\r\n\r\nnot a size\r\n`,
    'a broken address': `${start.replace('/api/v1/health', '/%zz')}Connection: close\r\n\r\n`,
  };
  const cases = LOG_LEVELS.flatMap((level) => Object.entries(requests).map(([name, data]) => ({ level, name, data })));

  test.each(cases)('with $name never log the identity at level $level', async ({ level, data }) => {
    context = await createTestApp(level);
    await context.app.listen({ host: '127.0.0.1', port: 0 });
    const socket = connect({ host: '127.0.0.1', port: (context.app.server.address() as AddressInfo).port });
    let answer = '';
    socket.on('data', (chunk) => (answer += chunk)).on('error', () => undefined);
    const closed = once(socket, 'close');
    socket.write(data);
    await closed;

    expect(answer).toMatch(/^HTTP\/1\.1 4/);
    if (level === 'trace') expect(context.logs()).not.toBe('');
    expectNoIdentity(context.logs() + answer);
  });
});

describe('createLogger', () => {
  function capture(write: (logger: ReturnType<typeof createLogger>) => void): string {
    let output = '';
    write(createLogger('api', 'trace', { write: (line) => void (output += line) }));
    return output;
  }
  const withPacket = () => Object.assign(new Error('Parse Error'), { code: 'HPE_INVALID', rawPacket: Buffer.from(identity) });
  const headers = { 'tailscale-user-login': identity };

  test.each<[string, object]>([
    ['an error', { err: withPacket() }],
    ['an error under another name', { problem: withPacket() }],
    ['a nested error', { err: new Error('outer', { cause: withPacket() }) }],
    ['a group of errors', { err: new AggregateError([withPacket()], 'several') }],
    ['something thrown that is not an error', { err: { rawPacket: Buffer.from(identity), headers } }],
    ['headers', { headers }],
    ['headers inside a request', { request: { headers, rawHeaders: Object.entries(headers).flat() } }],
  ])('hides the identity in %s, also in child loggers', (_name, details) => {
    const output = capture((logger) => {
      logger.error(details, 'Failed');
      logger.child({ reqId: 'req-1' }).error(details, 'Failed in a child');
    });
    expect(output).toContain('Failed in a child');
    expectNoIdentity(output);
  });

  test('keeps what is needed to understand an error', () => {
    const error = Object.assign(new Error('Query failed', { cause: new Error('disk is full') }), { code: 'SQLITE_FULL' });
    const { err } = JSON.parse(capture((logger) => logger.error({ err: error }, 'Failed')));
    expect(err).toMatchObject({ type: 'Error', code: 'SQLITE_FULL', message: 'Query failed', cause: { type: 'Error' } });
    expect(err.stack).toContain('logging.test.ts');

    const several = new AggregateError([new Error('first'), new Error('second')], 'several');
    expect(JSON.parse(capture((logger) => logger.error(several))).err.errors).toMatchObject([
      { message: 'first' },
      { message: 'second' },
    ]);
  });

  test('keeps only the type and code of a cause, whose message can quote what a library read', () => {
    let parsing: unknown;
    try {
      JSON.parse('Ondina Vasconcelos escreveu isto');
    } catch (error) {
      parsing = error;
    }
    const network = Object.assign(new Error('connect refused by Ondina', { cause: parsing }), { code: 'ECONNREFUSED' });
    const logs = capture((logger) => logger.error({ err: new Error('Import failed', { cause: network }) }, 'Failed'));
    expect(logs).not.toMatch(/Ondina|Vasconcelos|escreveu/);
    expect(JSON.parse(logs).err).toMatchObject({
      message: 'Import failed',
      cause: { type: 'Error', code: 'ECONNREFUSED', cause: { type: 'SyntaxError' } },
    });
  });
});
