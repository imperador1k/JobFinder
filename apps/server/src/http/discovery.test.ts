import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  smartBoards,
  boards,
  defaults,
  emptyDetails,
  link,
  preferencesSchema,
  skillGapsSummarySchema,
} from '@jobfinder/shared';
import { readBoard } from '../modules/discovery/boards.ts';
import { dailyDue, discover, due, inbox, setPreferences } from '../modules/discovery/store.ts';
import { processAnalysisBatch } from '../modules/discovery/analysis-queue.ts';
import { createTestApp, now, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await t.close();
});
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

test('preference history is protected, deduplicated and restorable only explicitly', async () => {
  const historyUrl = url + '/preferences/history';
  const restoreUrl = url + '/preferences/restore';
  expect((await t.app.inject({ url: historyUrl })).statusCode).toBe(401);
  expect(
    (
      await t.app.inject({
        method: 'POST',
        url: restoreUrl,
        headers: ownerHeaders,
        payload: { id: 1 },
      })
    ).statusCode,
  ).toBe(403);
  const put = (commute: number) =>
    t.app.inject({
      method: 'PUT',
      url: url + '/preferences',
      headers,
      payload: { ...defaults, commute },
    });
  expect((await put(30)).statusCode).toBe(200);
  expect((await put(30)).statusCode).toBe(200);
  let history = (await t.app.inject({ url: historyUrl, headers })).json();
  expect(history.items).toHaveLength(1);
  expect(history.items[0].preferences.commute).toBe(30);
  expect((await put(45)).statusCode).toBe(200);
  history = (await t.app.inject({ url: historyUrl, headers })).json();
  expect(history.items.map((entry: { preferences: { commute: number } }) => entry.preferences.commute)).toEqual([
    45, 30,
  ]);

  const older = history.items[1].id as number;
  const restore = await t.app.inject({
    method: 'POST',
    url: restoreUrl,
    headers,
    payload: { id: older },
  });
  expect(restore.statusCode).toBe(200);
  expect(restore.json()).toMatchObject({ ok: true, preferences: { commute: 30 } });
  expect(inbox(t.db).preferences.commute).toBe(30);
  history = (await t.app.inject({ url: historyUrl, headers })).json();
  expect(history.items.map((entry: { preferences: { commute: number } }) => entry.preferences.commute)).toEqual([
    30, 45, 30,
  ]);

  const secret = 'private@example.org';
  for (const payload of [{ id: older, note: secret }, { id: secret }, { id: 0 }]) {
    const res = await t.app.inject({ method: 'POST', url: restoreUrl, headers, payload });
    expect(res.statusCode).toBe(400);
    expect(res.body + t.logs()).not.toContain(secret);
  }
  const unknown = await t.app.inject({ method: 'POST', url: restoreUrl, headers, payload: { id: 999 } });
  expect(unknown.statusCode).toBe(404);
  expect(unknown.json()).toMatchObject({ error: { code: 'not_found' } });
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

test('application checklist and state history are explicit, persisted and leave matching unchanged', async () => {
  await add();
  const baseline = inbox(t.db).items[0]!;
  const checklistUrl = url + '/checklist';
  const itemUrl = url + '/item';

  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: checklistUrl,
        headers: {},
        payload: { ref, item: 'listing_reviewed', done: true },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: checklistUrl,
        headers: ownerHeaders,
        payload: { ref, item: 'listing_reviewed', done: true },
      })
    ).statusCode,
  ).toBe(403);

  const tick = await t.app.inject({
    method: 'PATCH',
    url: checklistUrl,
    headers,
    payload: { ref, item: 'listing_reviewed', done: true },
  });
  expect(tick.statusCode).toBe(200);
  expect(tick.json()).toEqual({ ok: true });
  const ticked = inbox(t.db).items[0]!;
  expect(ticked.checklist?.find((entry) => entry.id === 'listing_reviewed')).toMatchObject({
    done: true,
    updatedAt: now.getTime(),
  });
  expect(ticked.match).toEqual(baseline.match);

  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: checklistUrl,
        headers,
        payload: { ref, item: 'listing_reviewed', done: false },
      })
    ).statusCode,
  ).toBe(200);
  expect(inbox(t.db).items[0]?.checklist?.find((entry) => entry.id === 'listing_reviewed')).toMatchObject({
    done: false,
    updatedAt: null,
  });

  const secret = 'private@example.org';
  for (const payload of [
    { ref, item: 'listing_reviewed', done: true, note: secret },
    { ref, item: 'unknown_item', done: true },
    { ref, item: 'listing_reviewed', done: 'yes' },
  ]) {
    const res = await t.app.inject({ method: 'PATCH', url: checklistUrl, headers, payload });
    expect(res.statusCode).toBe(400);
    expect(res.body + t.logs()).not.toContain(secret);
  }
  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: checklistUrl,
        headers,
        payload: { ref: { ...ref, id: '999' }, item: 'listing_reviewed', done: true },
      })
    ).statusCode,
  ).toBe(404);

  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: itemUrl,
        headers,
        payload: { ref, state: 'saved' },
      })
    ).statusCode,
  ).toBe(200);
  expect(inbox(t.db).items[0]?.stateHistory).toEqual([{ state: 'saved', at: now.getTime() }]);
  await t.app.inject({ method: 'PATCH', url: itemUrl, headers, payload: { ref, state: 'saved' } });
  expect(inbox(t.db).items[0]?.stateHistory).toHaveLength(1);
  await t.app.inject({ method: 'PATCH', url: itemUrl, headers, payload: { ref, state: 'applied' } });
  const after = inbox(t.db).items[0]!;
  expect(after.stateHistory?.map((entry) => entry.state)).toEqual(['applied', 'saved']);
  expect(after.match).toEqual(baseline.match);
  expect(after.checklist?.find((entry) => entry.id === 'applied')?.done).toBe(true);
});

test('cover letter endpoint is protected, grounded and never echoes profile contact details', async () => {
  const letterUrl = url + '/cover-letter';
  await add();
  const details = {
    ...emptyDetails,
    role: 'BACKEND_DEVELOPMENT' as const,
    seniority: 'JUNIOR' as const,
    skills: ['NODEJS' as const, 'KUBERNETES' as const],
    model: 'remote' as const,
    portugal: 'yes' as const,
    yearsRequired: 0,
    finalYear: 'yes' as const,
    hours: 'fixed' as const,
    workload: 'full_time' as const,
    period: 'classes' as const,
    end: '16:30' as const,
    contract: 'permanent' as const,
    paid: 'yes' as const,
    minimumConfirmed: 'yes' as const,
  };
  await t.app.inject({ method: 'PATCH', url: url + '/item', headers, payload: { ref, details } });
  const missingProfile = await t.app.inject({
    method: 'POST',
    url: letterUrl,
    headers,
    payload: { ref },
  });
  expect(missingProfile.statusCode).toBe(422);
  expect(missingProfile.json()).toMatchObject({ error: { message: 'Guarda primeiro o perfil aprovado em «O meu CV».' } });
  const brokenFolder = join(t.dataDir, 'cv');
  mkdirSync(brokenFolder, { recursive: true });
  writeFileSync(join(brokenFolder, 'profile.json'), '{"secret":"private@example.org"');
  const invalidProfile = await t.app.inject({
    method: 'POST',
    url: letterUrl,
    headers,
    payload: { ref },
  });
  expect(invalidProfile.statusCode).toBe(422);
  expect(invalidProfile.json()).toMatchObject({
    error: { message: 'Preenche e guarda «O meu CV» corretamente antes de gerar a carta.' },
  });
  expect(invalidProfile.body + t.logs()).not.toContain('private@example.org');
  const profile = {
    version: 2,
    personal: {
      fullName: 'Example Candidate',
      email: 'private@example.org',
      phone: '+351 900000000',
      location: 'Lisboa',
      github: 'example',
    },
    headlines: [{ id: 'headline-1', title: 'Junior Backend Developer', tags: ['NODEJS'] }],
    summaries: [],
    skills: [
      {
        id: 'skill-1',
        name: 'Node.js',
        category: 'Backend',
        projectIds: ['project-1'],
        professionalUse: false,
        includeInCv: true,
        tags: ['NODEJS'],
      },
    ],
    projects: [
      {
        id: 'project-1',
        name: 'Example API',
        category: 'personal_project',
        technologies: ['Node.js'],
        bullets: [],
        features: [],
        problemsSolved: [],
        decisions: [],
        results: [],
        visibility: 'public',
        includeInCv: true,
        aiTextConsent: false,
        tags: ['NODEJS', 'BACKEND_DEVELOPMENT'],
      },
    ],
    experience: [],
    education: [],
    languages: [],
  };
  const folder = join(t.dataDir, 'cv');
  mkdirSync(folder, { recursive: true });
  const profilePath = join(folder, 'profile.json');
  writeFileSync(profilePath, JSON.stringify(profile, null, 2));
  const profileBefore = readFileSync(profilePath);

  expect(
    (await t.app.inject({ method: 'POST', url: letterUrl, headers: {}, payload: { ref } })).statusCode,
  ).toBe(401);
  expect(
    (await t.app.inject({ method: 'POST', url: letterUrl, headers: ownerHeaders, payload: { ref } })).statusCode,
  ).toBe(403);
  expect(
    (
      await t.app.inject({
        method: 'POST',
        url: letterUrl,
        headers,
        payload: { ref, note: 'private@example.org' },
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await t.app.inject({
        method: 'POST',
        url: letterUrl,
        headers,
        payload: { ref: { ...ref, id: '999' } },
      })
    ).statusCode,
  ).toBe(404);

  const response = await t.app.inject({ method: 'POST', url: letterUrl, headers, payload: { ref } });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const draft = response.json();
  expect(draft.subject).toContain('Desenvolvimento backend');
  expect(draft.subject).toContain('LinkedIn #123');
  expect(draft.evidencedSkills).toEqual(['Node.js']);
  expect(draft.gaps).toHaveLength(1);
  expect(draft.gaps[0]).toMatch(/^Kubernetes:/);
  expect(draft.body).toContain('Node.js');
  expect(draft.body).toContain('Example API');
  expect(draft.body).not.toContain('Kubernetes');
  expect(response.body + t.logs()).not.toContain('private@example.org');
  expect(response.body).not.toContain('900000000');
  expect(response.body + t.logs()).not.toContain('+351');
  expect(response.body + t.logs()).not.toContain('Lisboa');
  expect(Buffer.compare(readFileSync(profilePath), profileBefore)).toBe(0);
  expect(JSON.stringify(t.db.sqlite.prepare('SELECT * FROM application_checklist').all())).not.toContain('private@example.org');
  expect(JSON.stringify(t.db.sqlite.prepare('SELECT * FROM application_state_history').all())).not.toContain('private@example.org');

  await t.app.inject({
    method: 'PATCH',
    url: url + '/item',
    headers,
    payload: { ref, details: { ...details, role: null } },
  });
  const unknownRole = await t.app.inject({ method: 'POST', url: letterUrl, headers, payload: { ref } });
  expect(unknownRole.statusCode).toBe(422);
  expect(unknownRole.json()).toMatchObject({
    error: { message: 'Confirma a função da vaga antes de gerar a carta.' },
  });
});

test('skill gaps summary is aggregate-only, derived on read and grounded in the approved profile', async () => {
  await add();
  const details = {
    ...emptyDetails,
    role: 'BACKEND_DEVELOPMENT' as const,
    seniority: 'JUNIOR' as const,
    skills: ['NODEJS' as const, 'KUBERNETES' as const],
    model: 'remote' as const,
    portugal: 'yes' as const,
    yearsRequired: 0,
    finalYear: 'yes' as const,
    hours: 'fixed' as const,
    workload: 'full_time' as const,
    period: 'classes' as const,
    end: '16:30',
    contract: 'permanent' as const,
    paid: 'yes' as const,
    minimumConfirmed: 'yes' as const,
  };
  await t.app.inject({ method: 'PATCH', url: url + '/item', headers, payload: { ref, details } });

  const before = await t.app.inject({ url, headers });
  expect(before.statusCode).toBe(200);
  expect(skillGapsSummarySchema.parse(before.json().skillGaps)).toEqual({
    profileAvailable: false,
    considered: 1,
    withGaps: 0,
    learnable: [],
    hardExclusions: { opportunities: 0, categories: [] },
  });

  const profile = {
    version: 2,
    personal: {
      fullName: 'Example Candidate',
      email: 'private@example.org',
      location: 'Lisboa',
    },
    headlines: [],
    summaries: [],
    skills: [
      {
        id: 'skill-1',
        name: 'Node.js',
        category: 'Backend',
        projectIds: [],
        professionalUse: false,
        includeInCv: true,
        tags: ['NODEJS'],
      },
    ],
    projects: [],
    experience: [],
    education: [],
    languages: [],
  };
  mkdirSync(join(t.dataDir, 'cv'), { recursive: true });
  writeFileSync(join(t.dataDir, 'cv', 'profile.json'), JSON.stringify(profile));

  const after = await t.app.inject({ url, headers });
  expect(after.statusCode).toBe(200);
  expect(after.headers['cache-control']).toBe('no-store');
  expect(skillGapsSummarySchema.parse(after.json().skillGaps)).toEqual({
    profileAvailable: true,
    considered: 1,
    withGaps: 1,
    learnable: [
      {
        skill: 'KUBERNETES',
        label: 'Kubernetes',
        topic: 'Estudar e praticar Kubernetes',
        opportunities: 1,
        share: 100,
      },
    ],
    hardExclusions: { opportunities: 0, categories: [] },
  });
  expect(after.body + t.logs()).not.toContain('private@example.org');
  expect(after.body + t.logs()).not.toContain('Lisboa');
  expect(JSON.stringify(t.db.sqlite.prepare('SELECT * FROM opportunities').all())).not.toContain(
    'private@example.org',
  );
});

test('manual Himalayas links require official job URLs and preserve the API application link', async () => {
  const id = 'acme/junior-linux-engineer';
  const apiUrl = 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api';
  const post = (payload: { source: string; id: string; applicationUrl?: string; jobicyUrl?: string }[]) =>
    t.app.inject({ method: 'POST', url: url + '/links', headers, payload });
  for (const bad of [
    [
      {
        source: 'Himalayas',
        id,
        applicationUrl: 'https://evil.example/companies/acme/jobs/junior-linux-engineer',
      },
    ],
    [{ source: 'Himalayas', id, applicationUrl: apiUrl.replace('utm_source=api', 'utm_source=other') }],
    [{ source: 'Himalayas', id: 'acme/../secret' }],
    [{ source: 'Himalayas', id, jobicyUrl: 'https://jobicy.com/jobs/123-example' }],
  ]) {
    const res = await post(bad);
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toContain('evil');
  }
  expect((await post([{ source: 'Himalayas', id, applicationUrl: apiUrl }])).json()).toEqual({ added: 1 });
  const item = inbox(t.db).items[0]!;
  expect(item).toMatchObject({ source: 'Himalayas', id, applicationUrl: apiUrl });
  expect(link(item)).toBe(apiUrl);
});

test('manual reopen overrides an automatic Himalayas expiry without changing manual details', async () => {
  const reference = { source: 'Himalayas', id: 'acme/junior-linux-engineer' };
  const apiUrl = 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api';
  await t.app.inject({
    method: 'POST',
    url: url + '/links',
    headers,
    payload: [{ ...reference, applicationUrl: apiUrl }],
  });
  const expired = now.getTime() - 1_000;
  t.db.sqlite
    .prepare('UPDATE opportunities SET expires_at = ?, closed_at = ? WHERE key = ?')
    .run(expired, expired, 'Himalayas:acme/junior-linux-engineer');
  expect(inbox(t.db).items[0]?.closedAt).toBe(expired);
  expect(
    (
      await t.app.inject({
        method: 'PATCH',
        url: url + '/item',
        headers,
        payload: { ref: reference, closed: false },
      })
    ).statusCode,
  ).toBe(200);
  const item = inbox(t.db).items[0]!;
  expect(item.closedAt).toBeNull();
  expect(item.expiresAt).toBeNull();
});

test('discovery search keeps the optional Himalayas key server-side and sends it only to Himalayas', async () => {
  const secret = 'hml_test_route_secret_1234567890';
  vi.stubEnv('HIMALAYAS_API_KEY', secret);
  const calls: { url: string; auth: string | undefined }[] = [];
  const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const endpoint = new URL(String(input));
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    calls.push({ url: String(input), auth });
    if (endpoint.hostname === 'himalayas.app') {
      return Response.json({ updatedAt: 0, offset: 0, limit: 20, totalCount: 0, jobs: [] });
    }
    if (endpoint.hostname === 'jobicy.com') {
      return Response.json({ success: true, appliedFilters: { geo: 'portugal' }, jobs: [] });
    }
    if (endpoint.hostname === 'remotive.com') return Response.json({ jobs: [] });
    if (endpoint.hostname === 'api.smartrecruiters.com') {
      return Response.json({ offset: 0, totalFound: 0, content: [] });
    }
    if (endpoint.hostname === 'boards-api.greenhouse.io' || endpoint.hostname === 'api.ashbyhq.com') {
      return Response.json({ jobs: [] });
    }
    throw new Error('unexpected provider');
  });
  vi.stubGlobal('fetch', request);
  const res = await t.app.inject({ method: 'POST', url: url + '/search', headers });
  expect(res.statusCode).toBe(200);
  const report = res.json();
  expect(report).toMatchObject({ added: 0, failed: [] });
  expect(report.sourcesSuccessful).toContain('Himalayas');
  expect(calls.some((call) => call.auth === 'Bearer ' + secret)).toBe(true);
  const himalayasCalls = calls.filter((call) => call.url.startsWith('https://himalayas.app/'));
  expect(himalayasCalls.length).toBeGreaterThan(0);
  for (const call of himalayasCalls) expect(call.auth).toBe('Bearer ' + secret);
  for (const call of calls) {
    if (!call.url.startsWith('https://himalayas.app/')) expect(call.auth).toBeUndefined();
  }
  const stored = JSON.stringify([
    t.db.sqlite.prepare('SELECT * FROM opportunities').all(),
    t.db.sqlite.prepare('SELECT * FROM discovery_settings').all(),
    t.db.sqlite.prepare('SELECT * FROM preference_history').all(),
    report,
    t.logs(),
  ]);
  expect(stored).not.toContain(secret);
});
