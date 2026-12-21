import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { smartBoards, boards, defaults, emptyDetails, preferencesSchema } from '@jobfinder/shared';
import { readBoard } from '../modules/discovery/boards.ts';
import { dailyDue, discover, due, inbox, setPreferences } from '../modules/discovery/store.ts';
import { processAnalysisBatch } from '../modules/discovery/analysis-queue.ts';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => t.close());
const headers = { ...ownerHeaders, origin: publicOrigin };
const url = '/api/v1/discovery';
const ref = { source: 'LinkedIn', id: '123' };
const add = () => t.app.inject({ method: 'POST', url: url + '/links', headers, payload: [ref, ref] });
const item = {
  id: '1212',
  name: 'Junior Backend Developer Node.js private@example.org',
  typeOfEmployment: { id: 'permanent', label: 'Full-time' },
  location: { country: 'pt', city: 'Lisboa', hybrid: true },
  releasedDate: '2026-12-10T00:00:00.000Z',
};
const at = Date.parse('2026-12-10T08:00:00Z');

test('existing identity and origin checks protect new routes', async () => {
  expect((await t.app.inject({ url })).statusCode).toBe(401);
  expect(
    (await t.app.inject({ method: 'POST', url: url + '/links', headers: ownerHeaders, payload: [ref] }))
      .statusCode,
  ).toBe(403);
  expect(inbox(t.db).items).toHaveLength(0);
});
test('deduplicates across imports and preserves feedback and preferences', async () => {
  expect((await add()).json()).toEqual({ added: 1 });
  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: url + '/item',
        headers,
        payload: { ref, state: 'saved', details: { ...emptyDetails, paid: 'no' } },
      })
    ).statusCode,
  ).toBe(200);
  expect((await add()).json()).toEqual({ added: 0 });
  expect(
    (
      await t.app.inject({
        method: 'PUT',
        url: url + '/preferences',
        headers,
        payload: { ...defaults, commute: 60 },
      })
    ).statusCode,
  ).toBe(200);
  const res = await t.app.inject({ url, headers });
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.json()).toMatchObject({
    items: [{ ...ref, state: 'saved', match: { status: 'excluded' } }],
    preferences: { commute: 60 },
  });
});
test('manual closed state preserves history and can be reopened', async () => {
  await add();
  const mark = await t.app.inject({
    method: 'PATCH',
    url: url + '/item',
    headers,
    payload: { ref, closed: true },
  });
  expect(mark.statusCode).toBe(200);
  expect(inbox(t.db).items[0]?.closedAt).toEqual(Date.parse('2026-12-10T07:00:00.000Z'));
  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: url + '/item',
        headers,
        payload: { ref, closed: false },
      })
    ).statusCode,
  ).toBe(200);
  expect(inbox(t.db).items[0]?.closedAt).toBeNull();
});
test('rejects unknown fields and invalid preferences without echoing input', async () => {
  const secret = 'private@example.org';
  for (const payload of [[{ ...ref, title: secret }], [{ ...ref, id: secret }], [{ ...ref, source: 'itjobs' }]]) {
    const res = await t.app.inject({ method: 'POST', url: url + '/links', headers, payload });
    expect(res.statusCode).toBe(400);
    expect(res.body + t.logs()).not.toContain(secret);
  }
  expect(
    (
      await t.app.inject({
        method: 'PUT',
        url: url + '/preferences',
        headers,
        payload: { ...defaults, classStart: '20:00' },
      })
    ).statusCode,
  ).toBe(400);
  expect(inbox(t.db)).toMatchObject({ items: [], preferences: defaults });
});
test('public boards retain codes only and ignore irrelevant rows', () => {
  const rows = readBoard('Devoteam', {
    content: [
      item,
      { ...item, name: 'Distributed Cloud | Career Manager' },
      { ...item, location: { country: 'fr' } },
    ],
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]?.details).toMatchObject({
    workload: 'full_time',
    contract: null,
    model: 'hybrid',
    district: 'LISBOA',
    role: 'BACKEND_DEVELOPMENT',
    seniority: 'JUNIOR',
  });
  expect(JSON.stringify(rows)).not.toContain('private');
  expect(() => readBoard('BoschGroup', { content: [{ other: 'invalid' }] })).toThrow();
});
test('partial failure does not roll back working boards and duplicate runs do not overlap', async () => {
  const load = async (b: (typeof boards)[number]) => {
    if (b === 'Devoteam') throw Error('private@example.org');
    if (!smartBoards.some((s) => s === b)) return [];
    return readBoard(b as (typeof smartBoards)[number], { content: [item] });
  };
  const signal = new AbortController().signal;
  const run = () => discover(t.db, at, signal, load);
  const first = run();
  expect(await run()).toBeNull();
  expect(await first).toMatchObject({
    added: smartBoards.length - 1,
    failed: ['Devoteam'],
    at,
    attempted: boards.length,
    successful: boards.length - 1,
  });
  expect((await run())?.added).toBe(0);
  expect(JSON.stringify(inbox(t.db)) + t.logs()).not.toContain('private');
});
test('new supported vacancies queue independent analysis and duplicate imports preserve its result', async () => {
  const lead = {
    source: 'Cloudflare' as const,
    id: '123',
    details: { ...emptyDetails, role: 'SOFTWARE_DEVELOPMENT' as const },
    published: null,
  };
  const analyser = vi.fn(async () => ({
    hints: {
      skills: [{ code: 'LINUX' as const, requirement: 'REQUIRED' as const }],
      experience: { min: 2, max: null },
      experienceRequirements: [],
      conditions: ['SHIFT_WORK' as const],
      models: ['REMOTE' as const],
    },
    coverage: 80,
    descriptionComplete: true,
  }));
  const run = () => discover(t.db, at, new AbortController().signal, async () => [lead]);
  expect((await run())?.added).toBe(1);
  expect(inbox(t.db).analysis.pending).toBe(1);
  expect(inbox(t.db).items[0]?.details.skills).toEqual([]);
  expect((await processAnalysisBatch(
    t.db,
    () => at + 1000,
    new AbortController().signal,
    1,
    analyser,
  )).analysed).toBe(1);
  expect(inbox(t.db).items[0]?.details).toMatchObject({
    skills: ['LINUX'],
    yearsRequired: 2,
    hours: 'rotating',
  });
  expect(analyser).toHaveBeenCalledTimes(1);
  expect((await run())?.added).toBe(0);
  expect(analyser).toHaveBeenCalledTimes(1);
});
test('daily search is opt-in, respects Lisbon DST and catches up once', async () => {
  expect(due(Date.parse('2026-07-07T06:00:00Z'))).toBe(true);
  expect(due(Date.parse('2026-12-07T06:59:59Z'))).toBe(false);
  expect(due(Date.parse('2026-12-07T07:00:00Z'), undefined, '08:00')).toBe(false);
  expect(due(Date.parse('2026-12-07T07:00:00Z'), undefined, '07:00')).toBe(true);
  expect(due(Date.parse('2026-12-07T07:00:00Z'), Date.parse('2026-12-07T06:00:00Z'), '07:00')).toBe(true);
  expect(due(Date.parse('2026-12-07T07:00:00Z'), Date.parse('2026-12-07T07:00:00Z'), '07:00')).toBe(false);
  expect(dailyDue(t.db, at)).toBe(false);
  setPreferences(t.db, { ...defaults, daily: true });
  expect(dailyDue(t.db, at)).toBe(true);
  await discover(t.db, at, new AbortController().signal, async () => [], true);
  expect(dailyDue(t.db, at + 60000)).toBe(false);
  expect(dailyDue(t.db, at + 86400000)).toBe(true);
});
test('a manual search before the scheduled hour does not suppress the daily search by default', async () => {
  const before = Date.parse('2026-12-10T06:00:00Z');
  setPreferences(t.db, { ...defaults, daily: true, dailyTime: '07:00' });
  await discover(t.db, before, new AbortController().signal);
  expect(dailyDue(t.db, Date.parse('2026-12-10T07:00:00Z'))).toBe(true);
  setPreferences(t.db, { ...defaults, daily: true, dailyTime: '07:00', manualSearchSatisfiesDaily: true });
  expect(dailyDue(t.db, Date.parse('2026-12-10T07:00:00Z'))).toBe(true);
  await discover(t.db, Date.parse('2026-12-10T08:00:00Z'), new AbortController().signal);
  expect(dailyDue(t.db, Date.parse('2026-12-10T08:01:00Z'))).toBe(false);
  setPreferences(t.db, { ...defaults, daily: true, dailyTime: '07:00', manualSearchSatisfiesDaily: false });
  expect(dailyDue(t.db, Date.parse('2026-12-10T08:01:00Z'))).toBe(true);
}, 15000);
test('preferences saved before the manual-search option remain valid and default to not satisfying the daily run', () => {
  const { manualSearchSatisfiesDaily: _legacy, ...savedBeforeOption } = defaults;
  expect(preferencesSchema.parse(savedBeforeOption).manualSearchSatisfiesDaily).toBe(false);
});
test('aborting frees the lease and commits no partial data', async () => {
  const stop = new AbortController();
  const run = discover(t.db, at, stop.signal, async () => readBoard('Devoteam', { content: [item] }));
  stop.abort();
  await expect(run).rejects.toThrow();
  expect(inbox(t.db).items).toEqual([]);
  expect(await discover(t.db, at, new AbortController().signal, async () => [])).not.toBeNull();
});

test('rejects source text inside structured edits and keeps it out of SQLite and logs', async () => {
  await add();
  const marker = 'private@example.org';
  for (const extra of [{ title: marker }, { skills: [marker] }, { role: marker }]) {
    const res = await t.app.inject({
      method: 'PATCH',
      url: url + '/item',
      headers,
      payload: { ref, details: { ...emptyDetails, ...extra } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toContain(marker);
  }
  const rows = t.db.sqlite.prepare('SELECT * FROM opportunities').all();
  expect(JSON.stringify(rows) + t.logs()).not.toContain(marker);
  expect(inbox(t.db).items[0]?.details).toEqual(emptyDetails);
});

test.each([
  ['Lisbon', 'LISBOA'],
  ['Oeiras', 'LISBOA'],
  ['Ovar', 'AVEIRO'],
  ['Portugal', null],
])('recognises district for %s without guessing from a country', (city, expected) => {
  const content = [{ ...item, location: { country: 'pt', city } }];
  expect(readBoard('BoschGroup', { content })[0]?.details.district).toBe(expected);
});

test('Jobicy carries the approved link across edits and skips repeated fetches for an hour', async () => {
  const jobicyUrl = 'https://jobicy.com/jobs/456-support';
  const job = { source: 'Jobicy' as const, id: '456' };
  expect((await t.app.inject({ method: 'POST', url: url + '/links', headers, payload: [job] })).statusCode).toBe(
    400,
  );
  let calls = 0;
  const run = (time: number) =>
    discover(t.db, time, new AbortController().signal, async (b) => {
      if (b !== 'Jobicy') return [];
      calls++;
      return [{ ...job, jobicyUrl, details: emptyDetails, published: null }];
    });

  await run(at);
  await t.app.inject({ method: 'PATCH', url: url + '/item', headers, payload: { ref: job, state: 'saved' } });
  await run(at + 1000);
  expect(calls).toBe(1);
  await run(at + 3600000);
  expect(calls).toBe(2);
  expect(inbox(t.db).items).toMatchObject([{ jobicyUrl, state: 'saved' }]);
});

test('Remotive polling is rate-limited to at most one check per seven hours', async () => {
  let checks = 0;
  const load = async (source: (typeof boards)[number]) => {
    if (source === 'Remotive') checks++;
    return [];
  };
  await discover(t.db, at, new AbortController().signal, load);
  await discover(t.db, at + 6 * 60 * 60 * 1000, new AbortController().signal, load);
  expect(checks).toBe(1);
  await discover(t.db, at + 7 * 60 * 60 * 1000, new AbortController().signal, load);
  expect(checks).toBe(2);
});

test('retains the safe job page after duplicate imports and rejects forged application links', async () => {
  const reference = { source: 'Net-Empregos', id: '321' };
  const page = 'https://www.net-empregos.com/321/junior-linux/';
  const post = (applicationUrl: string) =>
    t.app.inject({ method: 'POST', url: url + '/links', headers, payload: [{ ...reference, applicationUrl }] });
  for (const bad of ['https://evil.example/321', page + '?token=private', page.replace('321', '999')])
    expect((await post(bad)).statusCode).toBe(400);
  await t.app.inject({ method: 'POST', url: url + '/links', headers, payload: [reference] });
  expect((await post(page)).json().added).toBe(0);
  await t.app.inject({ method: 'POST', url: url + '/links', headers, payload: [reference] });
  expect(inbox(t.db).items[0]?.applicationUrl).toBe(page);
});
