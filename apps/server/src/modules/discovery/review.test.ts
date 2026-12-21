import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  defaults,
  emptyDetails,
  emptyProfile,
  type AnalysisSummary,
  type Opportunity,
} from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, writeTransaction, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunityAnalyses } from '../../database/schema.ts';
import { FACTS_VERSION } from '../facts/facts.ts';
import { inbox, insert } from './store.ts';
import { isStaleAnalysis, summarizeReview } from './review.ts';

const base: Opportunity = {
  source: 'Cloudflare',
  id: '1',
  details: { ...emptyDetails, role: 'BACKEND_DEVELOPMENT', seniority: 'JUNIOR', skills: ['LINUX'] },
  added: 100,
  published: null,
  state: 'new',
  match: {
    score: 90,
    coverage: 100,
    technicalRelevance: 80,
    technicalCoverage: 100,
    eligibility: 'eligible',
    status: 'recommended',
    reasons: [],
    questions: [],
    exclusions: [],
  },
};

const make = (
  status: Opportunity['match']['status'],
  extra: Partial<Opportunity> = {},
  match: Partial<Opportunity['match']> = {},
): Opportunity => ({
  ...base,
  ...extra,
  match: { ...base.match, status, ...match },
});

const analysis: AnalysisSummary = {
  pending: 2,
  processing: 1,
  analysed: 3,
  partial: 1,
  failed: 4,
  unavailable: 5,
  retryScheduled: 3,
  manualReview: 6,
};

test('summarizeReview counts active new roles, today, stale analyses and the queue', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const today = Date.parse('2026-12-21T09:00:00Z');
  const yesterday = Date.parse('2026-12-20T10:00:00Z');
  const promising = { technicalRelevance: 80, eligibility: 'unknown' as const, status: 'review_required' as const };
  const items: Opportunity[] = [
    make('recommended', { id: '1', added: today, analysis: { ...analysisItem(), stale: true } }),
    make('good_match', { id: '2', added: yesterday, published: yesterday }),
    make('review_required', { id: '3', added: today }, promising),
    make('review_required', { id: '4', added: yesterday }, { technicalRelevance: 40, eligibility: 'unknown' }),
    make('incomplete', { id: '5', added: yesterday }),
    make('excluded', { id: '6', added: today }),
    make('recommended', { id: '7', added: today, closedAt: 200 }),
    make('recommended', { id: '8', added: today, state: 'saved' }),
    make('review_required', {
      id: '9',
      added: today,
      state: 'ignored',
      analysis: { ...analysisItem(), stale: true },
    }),
  ];

  expect(summarizeReview(items, defaults, analysis, now)).toEqual({
    activeNew: 5,
    newToday: 2,
    recommended: 1,
    goodMatch: 1,
    confirmed: 2,
    promising: 1,
    reviewRequired: 2,
    incomplete: 1,
    staleAnalyses: 2,
    queue: { pending: 2, processing: 1, retryScheduled: 3, total: 6 },
    failedAnalyses: 4,
    unavailableAnalyses: 5,
    manualReview: 6,
  });
});

function analysisItem(): NonNullable<Opportunity['analysis']> {
  return {
    status: 'analysed',
    lastAttemptAt: 1,
    lastSuccessAt: 1,
    attemptCount: 1,
    nextRetryAt: null,
    extractorVersion: FACTS_VERSION - 1,
    failureReason: null,
    coverage: 100,
    manualInformationSupplied: false,
    stale: true,
  };
}

test('isStaleAnalysis only flags completed analyses from an older extractor version', () => {
  const old = FACTS_VERSION - 1;
  for (const status of ['analysed', 'partial', 'manual_review'] as const) {
    expect(isStaleAnalysis(status, old)).toBe(true);
    expect(isStaleAnalysis(status, FACTS_VERSION)).toBe(false);
  }
  for (const status of ['pending', 'processing', 'retry_scheduled', 'failed', 'unavailable'] as const) {
    expect(isStaleAnalysis(status, old)).toBe(false);
  }
});

let folder: string;
let db: Database;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-review-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test('inbox exposes aggregate review counts and per-item stale flags without private fields', () => {
  const details = {
    ...emptyDetails,
    role: 'BACKEND_DEVELOPMENT' as const,
    skills: ['LINUX' as const],
    seniority: 'JUNIOR' as const,
    model: 'remote' as const,
    portugal: 'yes' as const,
    yearsRequired: 0,
    workload: 'full_time' as const,
    hours: 'fixed' as const,
    end: '16:30',
    period: 'classes' as const,
    contract: 'permanent' as const,
    paid: 'yes' as const,
    minimumConfirmed: 'yes' as const,
    finalYear: 'yes' as const,
  };
  writeTransaction(db, () =>
    insert(
      db,
      [
        { source: 'Cloudflare', id: '101', details, published: null },
        { source: 'Cloudflare', id: '102', details, published: null },
      ],
      1_000,
    ),
  );
  db.orm
    .update(opportunityAnalyses)
    .set({ status: 'analysed', extractorVersion: FACTS_VERSION - 1, lastSuccessAt: 900, coverage: 100 })
    .where(eq(opportunityAnalyses.opportunityKey, 'Cloudflare:101'))
    .run();
  db.orm
    .update(opportunityAnalyses)
    .set({ status: 'analysed', extractorVersion: FACTS_VERSION, lastSuccessAt: 900, coverage: 100 })
    .where(eq(opportunityAnalyses.opportunityKey, 'Cloudflare:102'))
    .run();
  writeTransaction(db, () =>
    insert(db, [{ source: 'Cloudflare', id: '103', details, published: null }], 2_000),
  );

  const candidate = emptyProfile();
  candidate.personal.fullName = 'SEGREDO PESSOAL';
  candidate.personal.email = 'segredo@example.org';
  const box = inbox(db, candidate, 2_000);
  expect(box.review).toMatchObject({
    activeNew: 3,
    confirmed: 3,
    staleAnalyses: 1,
    queue: { pending: 1, processing: 0, retryScheduled: 0, total: 1 },
    failedAnalyses: 0,
    unavailableAnalyses: 0,
    manualReview: 0,
  });
  expect(box.items.find((item) => item.id === '101')?.analysis?.stale).toBe(true);
  expect(box.items.find((item) => item.id === '102')?.analysis?.stale).toBe(false);
  expect(box.items.find((item) => item.id === '103')?.analysis?.stale).toBe(false);
  expect(JSON.stringify(box.review)).not.toContain('SEGREDO');
  expect(JSON.stringify(box.review)).not.toContain('segredo@example.org');
});
