import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaults, emptyDetails, parseProfile, type AvailabilityRange, type Details } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, writeTransaction, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunities } from '../../database/schema.ts';
import { discover, inbox, insert, setPreferences } from './store.ts';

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
