// Test helper: a local HTTP server that answers like api.itjobs.pt. It is not the real service.
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';

export const testKey = 'test-key-never-log-me';

/** The documentation shows only part of the real list, so these ids are invented. */
const LOCATIONS = [
  'Aveiro', 'Açores', 'Beja', 'Braga', 'Bragança', 'Castelo Branco', 'Coimbra', 'Évora', 'Faro', 'Guarda', 'Leiria',
  'Lisboa', 'Madeira', 'Portalegre', 'Porto', 'Santarém', 'Setúbal', 'Viana do Castelo', 'Vila Real', 'Viseu', 'International',
];

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  parameters: Record<string, string>;
  at: number;
}

/** Answers one request. Returning false leaves it to the normal behaviour. */
export type Interception = (response: ServerResponse, request: ReceivedRequest) => void | false;

export interface FakeItJobs {
  baseUrl: string;
  requests: ReceivedRequest[];
  /** Every current listing, in the order of the list. */
  items: unknown[];
  /** The answer of /location/list.json. */
  locations: unknown[];
  /** The largest page size that the server accepts. */
  maxLimit: number;
  /** Each one is used once, in order, before the normal behaviour. */
  next: Interception[];
  close(): Promise<void>;
}

export function sendJson(response: ServerResponse, body: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

export async function startFakeItJobs(items: unknown[] = []): Promise<FakeItJobs> {
  const server = createServer(async (incoming, response) => {
    const parameters = Object.fromEntries(new URLSearchParams(await text(incoming)));
    const { method = '', url = '', headers } = incoming;
    const request: ReceivedRequest = { method, url, headers, parameters, at: performance.now() };
    fake.requests.push(request);
    const interception = fake.next.shift();
    if (interception && interception(response, request) !== false) return;

    // These errors, with status 200, were seen on the real service on 2026-12-10.
    if (!parameters.api_key) return sendJson(response, { error: { message: 'API key required.' } });
    if (parameters.api_key !== testKey) return sendJson(response, { error: { message: 'Invalid API Key' } });

    if (url === '/location/list.json') return sendJson(response, { total: fake.locations.length, results: fake.locations });
    if (url !== '/job/list.json') return sendJson(response, { error: { message: 'Not found.' } }, 404);

    const page = Number(parameters.page ?? 1);
    const limit = Math.min(Number(parameters.limit ?? 10), fake.maxLimit);
    const results = fake.items.slice((page - 1) * limit, page * limit);
    sendJson(response, { total: fake.items.length, page, limit, results });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const fake: FakeItJobs = {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests: [],
    items,
    locations: LOCATIONS.map((name, index) => ({ id: index + 1, name })),
    maxLimit: 100,
    next: [],
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
  return fake;
}
