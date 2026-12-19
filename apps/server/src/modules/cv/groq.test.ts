import { afterEach, expect, test, vi } from 'vitest';
import { GROQ_MODEL, chooseProjects } from './groq.ts';
import type { Profile } from './template.ts';

const projects: Profile['projects'] = ['Private name', 'Private company'].map((name, i) => ({
  name,
  tags: [i ? 'LINUX' : 'NODEJS'],
  stack: 'private stack',
  bullets: ['private words'],
}));
const job = { role: null, skills: ['LINUX'] as ['LINUX'] };
function mock(content: string, status = 200) {
  vi.stubEnv('GROQ_API_KEY', 'fake-key');
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ choices: [{ message: { content } }] }, { status }),
  );
  vi.stubGlobal('fetch', request);
  return request;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test('only sends codes and returns the original approved objects', async () => {
  const request = mock('{"order":[1,0]}');
  const result = await chooseProjects('', projects, job);
  expect(result?.[0]).toBe(projects[1]);
  const body = String(request.mock.calls[0]![1].body);
  expect(body).not.toMatch(/private|fake-key/i);
  expect(JSON.parse(JSON.parse(body).messages[1].content)).toEqual({ ...job, projects: [['NODEJS'], ['LINUX']] });
  const payload = JSON.parse(body);
  expect(payload.model).toBe(GROQ_MODEL);
  expect(payload.model).toBe('openai/gpt-oss-20b');
  expect(payload.reasoning_effort).toBe('low');
  expect(payload.max_completion_tokens).toBeGreaterThanOrEqual(512);
});
test.each([
  'invalid',
  '{"order":[0,0]}',
  '{"order":[1]}',
  '{"order":[0,2]}',
  '{"order":[0,1],"claim":"invented"}',
])('rejects %s', async (output) => {
  mock(output);
  expect(await chooseProjects('', projects, job)).toBeUndefined();
});
test('never sends unvalidated or empty inputs or requests without a key', async () => {
  const request = mock('');
  await chooseProjects('', projects, { role: null, skills: [] });
  await chooseProjects('', projects, { role: null, skills: ['private' as 'LINUX'] });
  vi.stubEnv('GROQ_API_KEY', '');
  await chooseProjects('missing-directory', projects, job);
  expect(request).not.toHaveBeenCalled();
});
test('falls back without retrying or propagating sensitive errors', async () => {
  const request = mock('{"order":[1,0]}', 429);
  expect(await chooseProjects('', projects, job)).toBeUndefined();
  expect(request).toHaveBeenCalledOnce();
  request.mockRejectedValueOnce(Error('secret'));
  expect(await chooseProjects('', projects, job)).toBeUndefined();
});
