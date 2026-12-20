import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyDetails, type Hints, type Reference } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunityAnalyses, opportunities } from '../../database/schema.ts';
import { FACTS_VERSION } from '../facts/facts.ts';
import { DescriptionFailure } from './analyse.ts';
import {
  analysisSummary,
  backfillAnalysisQueue,
  enqueueAnalysis,
  processAnalysisBatch,
  requestAnalysis,
} from './analysis-queue.ts';

let folder: string;
let db: Database;
const hints: Hints = {
  skills: [],
  experience: null,
  experienceRequirements: [],
  conditions: [],
  models: [],
};
const success = async () => ({ hints, coverage: 100, descriptionComplete: true });
const controller = () => new AbortController().signal;
const addOpportunity = (ref: Reference, now = 1_000) => {
  const key = `${ref.source}:${ref.id}`;
  db.orm.insert(opportunities).values({
    key,
    details: JSON.stringify(emptyDetails),
    state: 'new',
    added: now,
  }).run();
  return key;
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-analysis-queue-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test('backfills 206 old opportunities and processes later arrivals without a fixed cap', async () => {
  for (let id = 1; id <= 206; id++) addOpportunity({ source: 'PagerDuty', id: String(id) });
  expect(backfillAnalysisQueue(db, 1_000)).toBe(206);
  expect(backfillAnalysisQueue(db, 1_000)).toBe(0);

  for (let id = 207; id <= 209; id++) {
    const ref = { source: 'PagerDuty', id: String(id) } as const;
    addOpportunity(ref);
    enqueueAnalysis(db, ref, 1_000);
    enqueueAnalysis(db, ref, 1_000);
  }
  expect(analysisSummary(db).pending).toBe(209);

  let processed = 0;
  for (let batch = 0; batch < 50 && analysisSummary(db).pending > 0; batch++) {
    const result = await processAnalysisBatch(db, () => 1_000, controller(), 5, success);
    expect(result.processed).toBeLessThanOrEqual(5);
    processed += result.processed;
  }
  expect(processed).toBe(209);
  expect(analysisSummary(db)).toMatchObject({ pending: 0, processing: 0, analysed: 209 });
}, 30_000);

test('preserves manual corrections and rotates sources fairly', async () => {
  const first = { source: 'BoschGroup', id: '1' } as const;
  const second = { source: 'BoschGroup', id: '2' } as const;
  const otherSource = { source: 'Devoteam', id: '3' } as const;
  for (const ref of [first, second, otherSource]) {
    const key = addOpportunity(ref);
    enqueueAnalysis(db, ref, 1_000);
    if (ref === first) {
      db.orm.update(opportunities).set({
        details: JSON.stringify({ ...emptyDetails, hours: 'fixed' }),
      }).where(eq(opportunities.key, key)).run();
      db.orm.update(opportunityAnalyses).set({ manualFields: ['hours'] })
        .where(eq(opportunityAnalyses.opportunityKey, key)).run();
    }
    expect(key).toBe(`${ref.source}:${ref.id}`);
  }

  const order: string[] = [];
  const analyse = async (ref: Reference) => {
    order.push(`${ref.source}:${ref.id}`);
    return {
      hints: { ...hints, conditions: ['SHIFT_WORK'] as Hints['conditions'] },
      coverage: 100,
      descriptionComplete: true,
    };
  };
  await processAnalysisBatch(db, () => 1_000, controller(), 1, analyse);
  await processAnalysisBatch(db, () => 1_001, controller(), 1, analyse);
  await processAnalysisBatch(db, () => 1_002, controller(), 1, analyse);

  expect(order).toEqual(['BoschGroup:1', 'Devoteam:3', 'BoschGroup:2']);
  const stored = JSON.parse(db.orm.select().from(opportunities)
    .where(eq(opportunities.key, 'BoschGroup:1')).get()!.details) as typeof emptyDetails;
  expect(stored.hours).toBe('fixed');
});

test('reprocesses outdated analyses without losing manual corrections', async () => {
  const ref = { source: 'PagerDuty', id: '4' } as const;
  const key = addOpportunity(ref);
  enqueueAnalysis(db, ref, 1_000);
  db.orm.update(opportunities).set({
    state: 'saved',
    details: JSON.stringify({ ...emptyDetails, hours: 'fixed' }),
  }).where(eq(opportunities.key, key)).run();
  db.orm.update(opportunityAnalyses).set({
    status: 'analysed',
    extractorVersion: FACTS_VERSION - 1,
    manualInformation: true,
    manualFields: ['hours'],
  }).where(eq(opportunityAnalyses.opportunityKey, key)).run();

  expect(backfillAnalysisQueue(db, 2_000)).toBe(0);
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, key)).get())
    .toMatchObject({ status: 'pending', manualInformation: true, manualFields: ['hours'] });

  await processAnalysisBatch(
    db,
    () => 2_000,
    controller(),
    1,
    async () => ({
      hints: { ...hints, conditions: ['SHIFT_WORK'] },
      coverage: 100,
      descriptionComplete: true,
    }),
  );
  expect(db.orm.select().from(opportunities).where(eq(opportunities.key, key)).get())
    .toMatchObject({ state: 'saved', details: JSON.stringify({ ...emptyDetails, hours: 'fixed' }) });
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, key)).get())
    .toMatchObject({
      status: 'analysed',
      extractorVersion: FACTS_VERSION,
      manualInformation: true,
      manualFields: ['hours'],
    });
});

test('persists bounded retry state across restart and honors Retry-After', async () => {
  const ref = { source: 'PagerDuty', id: '500' } as const;
  const key = addOpportunity(ref);
  enqueueAnalysis(db, ref, 1_000);
  let first = true;
  const flaky = async () => {
    if (first) {
      first = false;
      throw new DescriptionFailure('provider_rate_limited', true, 5_000);
    }
    return success();
  };
  await processAnalysisBatch(db, () => 1_000, controller(), 1, flaky);
  expect(analysisSummary(db).retryScheduled).toBe(1);
  expect(db.orm.select().from(opportunityAnalyses).get()).toMatchObject({
    status: 'retry_scheduled',
    attemptCount: 1,
    nextRetryAt: 6_000,
  });

  db.close();
  db = openDatabase(join(folder, 'jobfinder.db'));
  expect(analysisSummary(db).retryScheduled).toBe(1);
  expect((await processAnalysisBatch(db, () => 5_999, controller(), 1, success)).processed).toBe(0);
  expect((await processAnalysisBatch(db, () => 6_000, controller(), 1, success)).processed).toBe(1);
  expect(db.orm.select().from(opportunityAnalyses).where(eq(opportunityAnalyses.opportunityKey, key)).get())
    .toMatchObject({ opportunityKey: key, status: 'analysed', attemptCount: 2 });
});

test('caps Retry-After and stops transient failures after six attempts', async () => {
  const delayedRef = { source: 'PagerDuty', id: '501' } as const;
  addOpportunity(delayedRef);
  enqueueAnalysis(db, delayedRef, 1_000);
  await processAnalysisBatch(
    db,
    () => 1_000,
    controller(),
    1,
    async () => { throw new DescriptionFailure('provider_rate_limited', true, 10 * 86_400_000); },
  );
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, 'PagerDuty:501')).get())
    .toMatchObject({ status: 'retry_scheduled', nextRetryAt: 86_401_000 });

  const exhaustedRef = { source: 'PagerDuty', id: '502' } as const;
  addOpportunity(exhaustedRef);
  enqueueAnalysis(db, exhaustedRef, 1_000);
  let at = 1_000;
  for (let attempt = 1; attempt <= 6; attempt++) {
    await processAnalysisBatch(
      db,
      () => at,
      controller(),
      1,
      async () => { throw new DescriptionFailure('provider_unavailable', true); },
    );
    const row = db.orm.select().from(opportunityAnalyses)
      .where(eq(opportunityAnalyses.opportunityKey, 'PagerDuty:502')).get()!;
    expect(row.attemptCount).toBe(attempt);
    if (attempt < 6) {
      expect(row.status).toBe('retry_scheduled');
      at = row.nextRetryAt!;
    } else {
      expect(row).toMatchObject({ status: 'failed', failureReason: 'retry_exhausted' });
    }
  }
});

test('requestAnalysis requeues one job, preserves manual fields and can process only that key', async () => {
  const target = { source: 'PagerDuty', id: '700' } as const;
  const other = { source: 'PagerDuty', id: '701' } as const;
  const targetKey = addOpportunity(target);
  const otherKey = addOpportunity(other);
  enqueueAnalysis(db, target, 1_000);
  enqueueAnalysis(db, other, 1_000);
  db.orm.update(opportunityAnalyses).set({
    status: 'failed',
    attemptCount: 6,
    failureReason: 'retry_exhausted',
    manualInformation: true,
    manualFields: ['hours'],
  }).where(eq(opportunityAnalyses.opportunityKey, targetKey)).run();

  requestAnalysis(db, target, 2_000);
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, targetKey)).get())
    .toMatchObject({
      status: 'pending',
      attemptCount: 0,
      failureReason: null,
      nextRetryAt: null,
      manualInformation: true,
      manualFields: ['hours'],
    });

  const order: string[] = [];
  const result = await processAnalysisBatch(
    db,
    () => 2_000,
    controller(),
    5,
    async (ref) => {
      order.push(`${ref.source}:${ref.id}`);
      return success();
    },
    targetKey,
  );
  expect(result).toMatchObject({ processed: 1, analysed: 1 });
  expect(order).toEqual([targetKey]);
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, targetKey)).get())
    .toMatchObject({ status: 'analysed', manualFields: ['hours'] });
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, otherKey)).get())
    .toMatchObject({ status: 'pending', attemptCount: 0 });
});

test('requestAnalysis creates a pending row when the job was never queued', () => {
  const ref = { source: 'Cloudflare', id: '702' } as const;
  const key = addOpportunity(ref);
  requestAnalysis(db, ref, 3_000);
  expect(db.orm.select().from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, key)).get())
    .toMatchObject({ status: 'pending', source: 'Cloudflare', attemptCount: 0, failureReason: null });
});
