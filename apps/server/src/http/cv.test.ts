import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';
import { renderPdf, Overflow } from '../modules/cv/render.ts';

vi.mock('../modules/cv/render.ts', () => ({ renderPdf: vi.fn(), Overflow: class extends Error {} }));
const headers = { ...ownerHeaders, origin: publicOrigin };
const ref = { source: 'LinkedIn', id: '123' };
const payload = { ref, photo: false };
const request = { method: 'POST' as const, url: '/api/v1/cv', headers, payload };
let t: TestApp;
beforeEach(async () => {
  vi.resetAllMocks();
  t = await createTestApp();
  await t.app.inject({ method: 'POST', url: '/api/v1/discovery/links', headers, payload: [ref] });
});
afterEach(() => t.close());

test('requires owner and origin, rejects extra data and unknown references before rendering', async () => {
  expect((await t.app.inject({ ...request, headers: {} })).statusCode).toBe(401);
  expect((await t.app.inject({ ...request, headers: ownerHeaders })).statusCode).toBe(403);
  expect((await t.app.inject({ ...request, payload: { ...payload, profile: 'untrusted' } })).statusCode).toBe(400);
  expect(
    (await t.app.inject({ ...request, payload: { ...payload, ref: { ...ref, id: '999' } } })).statusCode,
  ).toBe(404);
  expect(renderPdf).not.toHaveBeenCalled();
});
test('returns a private PDF with a safe filename and optional photo', async () => {
  const pdf = Buffer.from('%PDF-test');
  vi.mocked(renderPdf).mockResolvedValueOnce(pdf);
  const res = await t.app.inject({ ...request, payload: { ...payload, photo: true } });
  expect(res.headers['content-type']).toBe('application/pdf');
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['content-disposition']).toContain('CV-LinkedIn-123-photo.pdf');
  expect(res.rawPayload).toEqual(pdf);
  expect(renderPdf).toHaveBeenCalledWith(expect.any(String), expect.objectContaining(ref), true);
});
test('allows one render, suppresses profile details on failure and releases the lock', async () => {
  let reject!: (e: Error) => void;
  const task = {
    promise: new Promise<Buffer>((_, fail) => {
      reject = fail;
    }),
  };
  vi.mocked(renderPdf).mockReturnValueOnce(task.promise).mockRejectedValueOnce(new Overflow());
  const first = t.app.inject(request).then((r) => r);
  await vi.waitFor(() => expect(renderPdf).toHaveBeenCalledOnce());
  expect((await t.app.inject(request)).statusCode).toBe(409);
  reject(new Error('private@example.org'));
  const res = await first;
  expect(res.statusCode).toBe(500);
  expect(res.body + t.logs()).not.toContain('private@example.org');
  expect((await t.app.inject(request)).statusCode).toBe(422);
});

test.each([true, false])('reports Groq selection or fallback only when requested (%s)', async (used) => {
  vi.mocked(renderPdf).mockImplementationOnce(async (_folder, _item, _photo, report) => {
    report!(used);
    return Buffer.from('%PDF-test');
  });
  const result = await t.app.inject({ ...request, payload: { ...payload, groq: true } });
  expect(result.statusCode).toBe(200);
  expect(result.headers['x-cv-selection']).toBe(used ? 'groq' : 'local');
});
