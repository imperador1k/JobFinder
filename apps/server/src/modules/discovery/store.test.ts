import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boards, defaults, emptyDetails, parseProfile, type AvailabilityRange, type Details } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, writeTransaction, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunities } from '../../database/schema.ts';
import { archive } from '../cv/archive.ts';
import { HIMALAYAS_REFRESH_MS } from './himalayas.ts';
import {
  discover,
  inbox,
  insert,
  PREFERENCE_HISTORY_LIMIT,
  preferenceHistory,
  recordStateChange,
  restorePreferences,
  setChecklistItem,
  setPreferences,
} from './store.ts';

const ideal: Details = {
  ...emptyDetails,
  role: 'BACKEND_DEVELOPMENT',
  skills: ['NODEJS'],
  seniority: 'JUNIOR',
  finalYear: 'yes',
  yearsRequired: 0,
  model: 'remote',
  portugal: 'yes',
  period: 'classes',
  workload: 'full_time',
  hours: 'fixed',
  end: '16:30',
  contract: 'permanent',
  paid: 'yes',
  minimumConfirmed: 'yes',
};

const lead = {
  source: 'Cloudflare' as const,
  id: '101',
  details: ideal,
  published: null,
};

function profile(options: {
  skillTags?: Details['skills'];
  professional?: boolean;
  includeInMatching?: boolean;
  projectTags?: Details['skills'];
  availabilityRanges?: AvailabilityRange[];
} = {}) {
  return parseProfile({
    version: 2,
    personal: {
      fullName: 'Example Person',
      email: 'example@example.org',
      location: 'Portugal',
      ...(options.availabilityRanges ? { availabilityRanges: options.availabilityRanges } : {}),
    },
    headlines: [],
    summaries: [],
    skills: options.skillTags
      ? [
          {
            id: 'skill-1',
            name: 'Example skill',
            category: 'Backend',
            projectIds: options.projectTags ? ['project-1'] : [],
            professionalUse: options.professional ?? false,
            includeInCv: true,
            ...(options.includeInMatching !== undefined ? { includeInMatching: options.includeInMatching } : {}),
            tags: options.skillTags,
          },
        ]
      : [],
    projects: options.projectTags
      ? [
          {
            id: 'project-1',
            name: 'Example project',
            category: 'personal_project',
            technologies: ['Example'],
            bullets: [],
            features: [],
            problemsSolved: [],
            decisions: [],
            results: [],
            visibility: 'public',
            includeInCv: true,
            aiTextConsent: false,
            tags: options.projectTags,
          },
        ]
      : [],
    experience: [],
    education: [],
    languages: [],
  });
}

let folder: string;
let db: Database;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-store-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test('preference changes immediately recalculate derived matches without a migration', () => {
  writeTransaction(db, () => insert(db, [lead], 1_000));
  expect(inbox(db, undefined, 2_000).items[0]?.match).toMatchObject({
    status: 'recommended',
    eligibility: 'eligible',
  });

  setPreferences(db, { ...defaults, roles: ['DEVOPS'] });
  expect(inbox(db, undefined, 2_100).items[0]?.match).toMatchObject({
    status: 'not_recommended',
    eligibility: 'eligible',
    exclusions: [],
  });

  setPreferences(db, { ...defaults, models: ['hybrid'] });
  expect(inbox(db, undefined, 2_200).items[0]?.match).toMatchObject({
    status: 'excluded',
    eligibility: 'excluded',
    score: null,
  });
  expect(inbox(db, undefined, 2_200).items[0]?.match.exclusions).toContain('Regime fora das preferências');

  setPreferences(db, defaults);
  expect(inbox(db, undefined, 2_300).items[0]?.match).toMatchObject({
    status: 'recommended',
    eligibility: 'eligible',
    exclusions: [],
  });
});

test('availability date ranges never change matches or override hard exclusions', () => {
  const ranges: AvailabilityRange[] = [
    { id: 'availability-1', start: '2026-01-01', end: '2026-12-31', kind: 'unavailable', note: 'Exemplo' },
  ];
  const excludedLead = { ...lead, id: '102', details: { ...ideal, paid: 'no' as const } };
  writeTransaction(db, () => insert(db, [lead, excludedLead], 1_000));
  const withoutRanges = inbox(db, profile(), 2_000);
  const withRanges = inbox(db, profile({ availabilityRanges: ranges }), 2_000);

  expect(withRanges.items.map(({ id, match }) => ({ id, match }))).toEqual(
    withoutRanges.items.map(({ id, match }) => ({ id, match })),
  );
  expect(withRanges.review).toEqual(withoutRanges.review);
  expect(withRanges.items.find((item) => item.id === '101')?.match.status).toBe('recommended');
  expect(withRanges.items.find((item) => item.id === '102')?.match).toMatchObject({
    status: 'excluded',
    eligibility: 'excluded',
    score: null,
  });
});

test('profile evidence changes technical relevance and score on the next inbox read', () => {
  writeTransaction(db, () => insert(db, [lead], 1_000));

  const preferenceOnly = inbox(db, profile(), 2_000).items[0]?.match;
  expect(preferenceOnly).toMatchObject({ technicalRelevance: 58, score: 90, status: 'recommended' });

  const projectOnly = inbox(db, profile({ projectTags: ['NODEJS'] }), 2_000).items[0]?.match;
  expect(projectOnly).toMatchObject({ technicalRelevance: 76, score: 94 });
  expect(projectOnly!.technicalRelevance!).toBeGreaterThan(preferenceOnly!.technicalRelevance!);

  const profileSkill = inbox(db, profile({ skillTags: ['NODEJS'] }), 2_000).items[0]?.match;
  expect(profileSkill).toMatchObject({ technicalRelevance: 88, score: 97 });

  const professional = inbox(
    db,
    profile({ skillTags: ['NODEJS'], professional: true }),
    2_000,
  ).items[0]?.match;
  expect(professional).toMatchObject({ technicalRelevance: 100, score: 100 });

  const disabledForMatching = inbox(
    db,
    profile({
      skillTags: ['NODEJS'],
      professional: true,
      includeInMatching: false,
      projectTags: ['NODEJS'],
    }),
    2_000,
  ).items[0]?.match;
  expect(disabledForMatching).toMatchObject({ technicalRelevance: 76, score: 94 });
});

test('manual decisions and details survive preference changes and duplicate imports', async () => {
  writeTransaction(db, () => insert(db, [lead], 1_000));
  const manualDetails: Details = { ...ideal, paid: 'no' };
  db.orm
    .update(opportunities)
    .set({ state: 'saved', details: JSON.stringify(manualDetails) })
    .where(eq(opportunities.key, 'Cloudflare:101'))
    .run();

  setPreferences(db, { ...defaults, roles: ['DEVOPS'] });
  expect(inbox(db, profile(), 2_000).items[0]).toMatchObject({
    state: 'saved',
    details: { paid: 'no' },
    match: { status: 'excluded' },
  });

  const report = await discover(db, 5_000, new AbortController().signal, async (source) =>
    source === 'Cloudflare' ? [lead] : [],
  );
  expect(report).toMatchObject({ added: 0, successful: report?.attempted });
  const item = inbox(db, profile(), 6_000).items[0];
  expect(item).toMatchObject({
    state: 'saved',
    details: { paid: 'no' },
    verifiedAt: 5_000,
    match: { status: 'excluded' },
  });
});

test('rows stored before matching v3 recalculate to review_required or not_recommended on read', () => {
  const add = (id: string, details: Details) =>
    db.orm
      .insert(opportunities)
      .values({
        key: `Cloudflare:${id}`,
        details: JSON.stringify(details),
        state: 'new',
        added: 1_000,
      })
      .run();
  add('201', { ...ideal, model: 'unknown' });
  add('202', { ...ideal, role: 'FRONTEND_DEVELOPMENT' });

  const items = inbox(db, undefined, 2_000).items;
  const unknownModel = items.find((item) => item.id === '201')!;
  const roleMismatch = items.find((item) => item.id === '202')!;
  expect(unknownModel.match).toMatchObject({
    status: 'review_required',
    eligibility: 'unknown',
    exclusions: [],
  });
  expect(roleMismatch.match).toMatchObject({
    status: 'not_recommended',
    eligibility: 'eligible',
    exclusions: [],
  });
});

test('a failing provider is isolated and retried without advancing its rate limit', async () => {
  const signal = new AbortController().signal;
  const leadA = { source: 'Cloudflare' as const, id: '301', details: ideal, published: null };
  const leadB = { source: 'Devoteam' as const, id: '401', details: ideal, published: null };
  const remotiveLead = { source: 'Remotive' as const, id: '901', details: ideal, published: null };
  let failRemotive = true;
  const load = async (source: string) => {
    if (source === 'Remotive') {
      if (failRemotive) throw new Error('private@example.org');
      return [remotiveLead];
    }
    if (source === 'Cloudflare') return [leadA];
    if (source === 'Devoteam') return [leadB];
    return [];
  };

  const first = await discover(db, 5_000, signal, load as Parameters<typeof discover>[3]);
  expect(first).toMatchObject({ added: 2, failed: ['Remotive'] });
  expect(first!.successful).toBe((first!.attempted ?? 0) - 1);
  expect(JSON.stringify(first)).not.toContain('private');
  expect(inbox(db, undefined, 5_100).items.map((item) => item.id).sort()).toEqual(['301', '401']);
  expect(inbox(db, undefined, 5_100).report?.failed).toEqual(['Remotive']);

  failRemotive = false;
  const second = await discover(db, 5_000 + 3_600_000, signal, load as Parameters<typeof discover>[3]);
  expect(second).toMatchObject({ added: 1, failed: [], existing: 2 });
  expect(second!.sourcesAttempted).toContain('Remotive');
  expect(inbox(db, undefined, 5_000 + 3_600_100).items.map((item) => item.id).sort()).toEqual([
    '301',
    '401',
    '901',
  ]);
});

test('feedback signals never change matches, blocked gaps or hard exclusions', () => {
  const savedLead = { ...lead, id: '111' };
  const similarNew = { ...lead, id: '112' };
  const ignoredDetails: Details = {
    ...ideal,
    role: 'FRONTEND_DEVELOPMENT',
    skills: ['REACT'],
  };
  const ignoredLead = { ...lead, id: '113', details: ignoredDetails };
  const similarIgnored = { ...lead, id: '116', details: ignoredDetails };
  const excludedLead = { ...lead, id: '114', details: { ...ideal, paid: 'no' as const } };
  const blockedLead = { ...lead, id: '115', details: { ...ideal, model: 'unknown' as const } };
  writeTransaction(db, () =>
    insert(db, [savedLead, similarNew, ignoredLead, excludedLead, blockedLead, similarIgnored], 1_000),
  );

  const baseline = inbox(db, undefined, 2_000);
  const baselineMatches = new Map(baseline.items.map((item) => [item.id, item.match]));
  expect(baseline.feedback).toEqual({ positive: 0, negative: 0, active: false });

  db.orm
    .update(opportunities)
    .set({ state: 'saved' })
    .where(eq(opportunities.key, 'Cloudflare:111'))
    .run();
  db.orm
    .update(opportunities)
    .set({ state: 'ignored' })
    .where(eq(opportunities.key, 'Cloudflare:113'))
    .run();
  const after = inbox(db, undefined, 2_000);

  expect(after.feedback).toEqual({ positive: 1, negative: 1, active: true });
  const positive = after.items.find((item) => item.id === '112');
  expect(positive?.feedback?.score).toBeGreaterThan(0);
  expect(positive?.feedback?.reason).toContain('guardaste');
  const negative = after.items.find((item) => item.id === '116');
  expect(negative?.feedback?.score).toBeLessThan(0);
  expect(negative?.feedback?.reason).toContain('ignoraste');

  for (const item of after.items) {
    expect(item.match).toEqual(baselineMatches.get(item.id));
  }
  expect(after.items.find((item) => item.id === '111')?.feedback).toBeUndefined();
  expect(after.items.find((item) => item.id === '113')?.feedback).toBeUndefined();

  const excluded = after.items.find((item) => item.id === '114');
  expect(excluded?.feedback).toBeUndefined();
  expect(excluded?.match).toMatchObject({ status: 'excluded', eligibility: 'excluded', score: null });

  const blocked = after.items.find((item) => item.id === '115');
  expect(blocked?.match).toMatchObject({ status: 'review_required', eligibility: 'unknown' });
  expect(blocked?.match.questions.length).toBeGreaterThan(0);
});

test('preference history records explicit changes, restores explicitly and never bypasses matching rules', () => {
  const excludedLead = { ...lead, id: '102', details: { ...ideal, paid: 'no' as const } };
  const blockedLead = { ...lead, id: '103', details: { ...ideal, model: 'unknown' as const } };
  writeTransaction(db, () => insert(db, [lead, excludedLead, blockedLead], 1_000));
  expect(preferenceHistory(db)).toEqual([]);

  setPreferences(db, defaults, 2_000);
  expect(preferenceHistory(db)).toMatchObject([
    { savedAt: 2_000, preferences: { roles: defaults.roles, commute: defaults.commute } },
  ]);
  setPreferences(db, defaults, 2_100);
  expect(preferenceHistory(db)).toHaveLength(1);

  setPreferences(db, { ...defaults, roles: ['DEVOPS'] }, 2_200);
  const afterRole = preferenceHistory(db);
  expect(afterRole).toHaveLength(2);
  expect(afterRole[0]).toMatchObject({ savedAt: 2_200, preferences: { roles: ['DEVOPS'] } });
  expect(afterRole[1]?.preferences.roles).toEqual(defaults.roles);
  const mismatch = inbox(db, undefined, 2_300);
  expect(mismatch.items.find((item) => item.id === '101')?.match).toMatchObject({
    status: 'not_recommended',
    eligibility: 'eligible',
    exclusions: [],
  });
  expect(mismatch.items.find((item) => item.id === '102')?.match).toMatchObject({
    status: 'excluded',
    eligibility: 'excluded',
    score: null,
  });

  setPreferences(db, { ...defaults, models: ['hybrid'] }, 2_400);
  expect(inbox(db, undefined, 2_500).items.find((item) => item.id === '101')?.match).toMatchObject({
    status: 'excluded',
    score: null,
  });

  expect(restorePreferences(db, afterRole[1]!.id, 3_000)).toEqual(defaults);
  expect(inbox(db, undefined, 3_100).preferences).toEqual(defaults);
  const restored = inbox(db, undefined, 3_100);
  expect(restored.items.find((item) => item.id === '101')?.match).toMatchObject({
    status: 'recommended',
    eligibility: 'eligible',
    exclusions: [],
  });
  expect(restored.items.find((item) => item.id === '102')?.match).toMatchObject({
    status: 'excluded',
    eligibility: 'excluded',
    score: null,
  });
  const blocked = restored.items.find((item) => item.id === '103');
  expect(blocked?.match).toMatchObject({ status: 'review_required', eligibility: 'unknown', exclusions: [] });
  expect(blocked?.match.questions.length).toBeGreaterThan(0);
  expect(preferenceHistory(db)).toHaveLength(4);

  expect(restorePreferences(db, 9_999, 4_000)).toBeNull();
  expect(inbox(db, undefined, 4_100).preferences).toEqual(defaults);
  expect(preferenceHistory(db)).toHaveLength(4);
});

test('preference history is bounded to the newest entries', () => {
  for (let i = 0; i < PREFERENCE_HISTORY_LIMIT + 5; i++) setPreferences(db, { ...defaults, commute: i }, i + 1);
  const all = preferenceHistory(db, PREFERENCE_HISTORY_LIMIT + 10);
  expect(all).toHaveLength(PREFERENCE_HISTORY_LIMIT);
  expect(all[0]?.preferences.commute).toBe(PREFERENCE_HISTORY_LIMIT + 4);
  expect(all.at(-1)?.preferences.commute).toBe(5);
  expect(preferenceHistory(db)).toHaveLength(PREFERENCE_HISTORY_LIMIT);
  expect(preferenceHistory(db, 0)).toEqual([]);

  db.sqlite.prepare('INSERT INTO preference_history (saved_at, preferences) VALUES (?, ?)').run(999, '{"unknown":true}');
  const valid = preferenceHistory(db);
  expect(valid).toHaveLength(PREFERENCE_HISTORY_LIMIT - 1);
  const corruptId = db.sqlite.prepare('SELECT max(id) FROM preference_history').pluck().get() as number;
  expect(restorePreferences(db, corruptId, 1_000)).toBeNull();
});

test('repeated imports deduplicate, preserve manual work, reopen closed listings and keep reposts separate', async () => {
  const signal = new AbortController().signal;
  const longerUrl = 'https://jobs.smartrecruiters.com/Devoteam/401-junior-linux-engineer';
  const firstLead = { source: 'Devoteam' as const, id: '401', details: ideal, published: null };
  const firstRun = await discover(db, 5_000, signal, async (source) =>
    source === 'Devoteam' ? [firstLead, firstLead] : [],
  );
  expect(firstRun).toMatchObject({ added: 1, duplicate: 1, received: 2, existing: 0 });

  const key = 'Devoteam:401';
  const manual: Details = { ...ideal, paid: 'no' };
  db.orm
    .update(opportunities)
    .set({ state: 'saved', details: JSON.stringify(manual), closedAt: 6_000 })
    .where(eq(opportunities.key, key))
    .run();

  const repost = {
    source: 'Devoteam' as const,
    id: '402',
    details: { ...ideal, role: 'DEVOPS' as const },
    published: null,
  };
  const refreshed = { ...firstLead, applicationUrl: longerUrl };
  const secondRun = await discover(db, 10_000, signal, async (source) =>
    source === 'Devoteam' ? [refreshed, repost] : [],
  );
  expect(secondRun).toMatchObject({ added: 1, duplicate: 1, received: 2, existing: 1 });

  const items = inbox(db, undefined, 10_100).items;
  const original = items.find((item) => item.id === '401')!;
  const reposted = items.find((item) => item.id === '402')!;
  expect(original).toMatchObject({
    state: 'saved',
    details: { paid: 'no' },
    verifiedAt: 10_000,
    closedAt: null,
    applicationUrl: longerUrl,
  });
  expect(reposted).toMatchObject({ state: 'new', verifiedAt: 10_000, closedAt: null });
  expect(reposted.details.role).toBe('DEVOPS');
});

test('application checklist derives CV/state/conditions and persists explicit manual ticks', () => {
  const excludedLead = { ...lead, id: '102', details: { ...ideal, paid: 'no' as const } };
  const blockedLead = { ...lead, id: '103', details: { ...ideal, model: 'unknown' as const } };
  writeTransaction(db, () => insert(db, [lead, excludedLead, blockedLead], 1_000));

  const initial = inbox(db, undefined, 2_000);
  const item = initial.items.find((entry) => entry.id === '101')!;
  expect(item.checklist?.map((entry) => [entry.id, entry.done, entry.blocked, entry.manual])).toEqual([
    ['conditions', true, false, false],
    ['listing_reviewed', false, false, true],
    ['cv', false, false, false],
    ['documents_ready', false, false, true],
    ['applied', false, false, false],
  ]);
  expect(item.checklist?.every((entry) => entry.updatedAt === null)).toBe(true);
  expect(initial.items.find((entry) => entry.id === '102')?.checklist?.[0]).toMatchObject({
    id: 'conditions',
    done: false,
    blocked: true,
  });
  expect(initial.items.find((entry) => entry.id === '103')?.checklist?.[0]).toMatchObject({
    id: 'conditions',
    done: false,
    blocked: false,
  });

  expect(setChecklistItem(db, 'Cloudflare:101', 'listing_reviewed', true, 2_500)).toBe(true);
  expect(setChecklistItem(db, 'Cloudflare:101', 'listing_reviewed', true, 2_600)).toBe(true);
  expect(setChecklistItem(db, 'Cloudflare:999', 'listing_reviewed', true, 2_700)).toBe(false);
  let tick = inbox(db, undefined, 3_000).items.find((entry) => entry.id === '101')?.checklist?.[1];
  expect(tick).toMatchObject({ id: 'listing_reviewed', done: true, manual: true, updatedAt: 2_500 });
  expect(setChecklistItem(db, 'Cloudflare:101', 'listing_reviewed', false, 3_100)).toBe(true);
  tick = inbox(db, undefined, 3_200).items.find((entry) => entry.id === '101')?.checklist?.[1];
  expect(tick).toMatchObject({ id: 'listing_reviewed', done: false, updatedAt: null });

  const version = archive(db, { source: 'Cloudflare', id: '101' }, false, Buffer.from('%PDF-test'));
  expect(version.status).toBe('approved');
  db.orm.update(opportunities).set({ state: 'applied', closedAt: 4_000 }).where(eq(opportunities.key, 'Cloudflare:101')).run();
  const updated = inbox(db, undefined, 4_100).items.find((entry) => entry.id === '101')!;
  expect(updated.checklist?.map((entry) => [entry.id, entry.done, entry.blocked])).toEqual([
    ['conditions', false, true],
    ['listing_reviewed', false, false],
    ['cv', true, false],
    ['documents_ready', false, false],
    ['applied', true, false],
  ]);
});

test('application state history is derived newest-first with controlled states and timestamps', () => {
  writeTransaction(db, () => insert(db, [lead], 1_000));
  expect(inbox(db, undefined, 2_000).items[0]?.stateHistory).toEqual([]);

  writeTransaction(db, () => {
    recordStateChange(db, 'Cloudflare:101', 'saved', 2_100);
    recordStateChange(db, 'Cloudflare:101', 'applied', 2_200);
  });
  const item = inbox(db, undefined, 3_000).items[0]!;
  expect(item.stateHistory).toEqual([
    { state: 'applied', at: 2_200 },
    { state: 'saved', at: 2_100 },
  ]);
  expect(item.state).toBe('new');
  expect(item.match.status).toBe('recommended');
});

test('skill gaps aggregate from relevant opportunities on read without changing matches or storing profile data', () => {
  const profileWithEvidence = profile({ skillTags: ['NODEJS'], projectTags: ['DOCKER'] });
  const mixedLead = { ...lead, id: '131', details: { ...ideal, skills: ['NODEJS' as const, 'DOCKER' as const] } };
  const missingLead = {
    ...lead,
    id: '132',
    details: { ...ideal, skills: ['DOCKER' as const, 'KUBERNETES' as const] },
  };
  const excludedLead = {
    ...lead,
    id: '133',
    details: { ...ideal, paid: 'no' as const, skills: ['RUBY' as const] },
  };
  writeTransaction(db, () => insert(db, [mixedLead, missingLead, excludedLead], 1_000));

  const noProfile = inbox(db, undefined, 2_000);
  expect(noProfile.skillGaps).toEqual({
    profileAvailable: false,
    considered: 2,
    withGaps: 0,
    learnable: [],
    hardExclusions: { opportunities: 1, categories: [{ category: 'UNPAID', opportunities: 1 }] },
  });
  const baseline = inbox(db, profileWithEvidence, 2_100);
  expect(baseline.skillGaps).toEqual({
    profileAvailable: true,
    considered: 2,
    withGaps: 1,
    learnable: [
      {
        skill: 'KUBERNETES',
        label: 'Kubernetes',
        topic: 'Estudar e praticar Kubernetes',
        opportunities: 1,
        share: 50,
      },
    ],
    hardExclusions: { opportunities: 1, categories: [{ category: 'UNPAID', opportunities: 1 }] },
  });
  expect(baseline.items.find((item) => item.id === '131')?.match.status).toBe('recommended');
  const matches = new Map(baseline.items.map((item) => [item.id, item.match]));

  db.orm
    .update(opportunities)
    .set({ state: 'ignored' })
    .where(eq(opportunities.key, 'Cloudflare:132'))
    .run();
  const after = inbox(db, profileWithEvidence, 2_200);
  expect(after.skillGaps.considered).toBe(1);
  expect(after.skillGaps.learnable).toEqual([]);
  expect(after.skillGaps.hardExclusions).toEqual(baseline.skillGaps.hardExclusions);
  for (const item of after.items) expect(item.match).toEqual(matches.get(item.id));
});

test('Himalayas keeps the API apply link, closes on expiry or provider status and preserves manual work', async () => {
  const signal = new AbortController().signal;
  const expiresAt = 20_000;
  const url = 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api';
  const himalayasLead = {
    source: 'Himalayas' as const,
    id: 'acme/junior-linux-engineer',
    applicationUrl: url,
    details: ideal,
    published: 1_000,
    expiresAt,
  };
  writeTransaction(db, () => insert(db, [himalayasLead], 1_000));
  let item = inbox(db, undefined, 2_000).items.find((entry) => entry.source === 'Himalayas')!;
  expect(item).toMatchObject({
    source: 'Himalayas',
    id: 'acme/junior-linux-engineer',
    applicationUrl: url,
    expiresAt,
    closedAt: null,
    published: 1_000,
    verifiedAt: 1_000,
  });
  expect(item.checklist?.find((entry) => entry.id === 'conditions')?.done).toBe(true);

  db.orm
    .update(opportunities)
    .set({ state: 'saved', details: JSON.stringify({ ...ideal, paid: 'no' }) })
    .where(eq(opportunities.key, 'Himalayas:acme/junior-linux-engineer'))
    .run();
  const expired = inbox(db, undefined, expiresAt + 1);
  const expiredItem = expired.items.find((entry) => entry.source === 'Himalayas')!;
  expect(expiredItem).toMatchObject({
    closedAt: expiresAt,
    state: 'saved',
    details: { paid: 'no' },
  });
  expect(expiredItem.checklist?.find((entry) => entry.id === 'conditions')).toMatchObject({
    done: false,
    blocked: true,
  });
  expect(expired.review.activeNew).toBe(0);
  expect(expired.skillGaps.considered).toBe(0);

  const run = await discover(db, expiresAt + 10, signal, async () => []);
  expect(run).not.toBeNull();
  const row = db.orm
    .select()
    .from(opportunities)
    .where(eq(opportunities.key, 'Himalayas:acme/junior-linux-engineer'))
    .get()!;
  expect(row.closedAt).toBe(expiresAt);
  expect(row.state).toBe('saved');

  const fresh = { ...himalayasLead, expiresAt: expiresAt + 50_000 };
  writeTransaction(db, () => insert(db, [fresh], expiresAt + 20));
  item = inbox(db, undefined, expiresAt + 21).items.find((entry) => entry.source === 'Himalayas')!;
  expect(item).toMatchObject({
    closedAt: null,
    expiresAt: expiresAt + 50_000,
    verifiedAt: expiresAt + 20,
    state: 'saved',
    details: { paid: 'no' },
    applicationUrl: url,
  });

  writeTransaction(db, () =>
    insert(
      db,
      [
        {
          source: 'Himalayas' as const,
          id: 'acme/junior-linux-engineer',
          details: emptyDetails,
          published: null,
          closed: true,
          closedAt: 31_000,
        },
      ],
      expiresAt + 30,
    ),
  );
  item = inbox(db, undefined, expiresAt + 31).items.find((entry) => entry.source === 'Himalayas')!;
  expect(item).toMatchObject({ closedAt: 31_000, state: 'saved', details: { paid: 'no' } });

  writeTransaction(db, () =>
    insert(
      db,
      [
        {
          source: 'Himalayas' as const,
          id: 'acme/unknown-role',
          details: emptyDetails,
          published: null,
          closed: true,
        },
      ],
      expiresAt + 32,
    ),
  );
  expect(
    inbox(db, undefined, expiresAt + 33).items.some((entry) => entry.id === 'acme/unknown-role'),
  ).toBe(false);
});

test('Himalayas polls at most once per day, receives the optional key and isolates failures', async () => {
  const signal = new AbortController().signal;
  const key = 'hml_test_store_secret_1234567890';
  let calls = 0;
  let fail = true;
  let seenKey: string | undefined;
  const load = async (
    source: (typeof boards)[number],
    _signal: AbortSignal,
    context?: { himalayasApiKey?: string },
  ) => {
    if (source === 'Himalayas') {
      calls++;
      seenKey = context?.himalayasApiKey;
      if (fail) throw new Error('private@example.org');
    }
    if (source === 'Cloudflare') return [{ ...lead, id: '501' }];
    return [];
  };
  const start = 100_000;
  const first = await discover(db, start, signal, load as Parameters<typeof discover>[3], false, {
    himalayasApiKey: key,
  });
  expect(first).toMatchObject({ added: 1, failed: ['Himalayas'] });
  expect(JSON.stringify(first)).not.toContain('private@example.org');
  expect(seenKey).toBe(key);
  expect(calls).toBe(1);

  fail = false;
  const second = await discover(db, start + 60_000, signal, load as Parameters<typeof discover>[3]);
  expect(second).toMatchObject({ failed: [], added: 0 });
  expect(calls).toBe(2);

  await discover(db, start + 60_000 + HIMALAYAS_REFRESH_MS - 1, signal, load as Parameters<typeof discover>[3]);
  expect(calls).toBe(2);
  await discover(db, start + 60_000 + HIMALAYAS_REFRESH_MS, signal, load as Parameters<typeof discover>[3]);
  expect(calls).toBe(3);
});
