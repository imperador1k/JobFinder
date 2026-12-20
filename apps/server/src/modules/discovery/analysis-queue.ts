import { canAnalyse, detailsSchema, referenceSchema, sources, type Details, type Reference } from '@jobfinder/shared';
import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import { FACTS_VERSION } from '../facts/facts.ts';
import { writeTransaction, type Database } from '../../database/client.ts';
import {
  analysisQueueSettings,
  opportunityAnalyses,
  opportunities,
} from '../../database/schema.ts';
import { analyseForQueue, DescriptionFailure, mergeHints } from './analyse.ts';

const RETRY_LIMIT = 6;
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 86_400_000;
const LEASE_MS = 60_000;
const DEFAULT_BATCH_SIZE = 2;
const queueSources = sources.filter((source) => canAnalyse(source));

export type AnalysisQueueStatus =
  | 'pending'
  | 'processing'
  | 'analysed'
  | 'partial'
  | 'failed'
  | 'unavailable'
  | 'retry_scheduled'
  | 'manual_review';

export function enqueueAnalysis(db: Database, ref: Reference, now: number): void {
  const key = `${ref.source}:${ref.id}`;
  const supported = canAnalyse(ref.source);
  const existing = db.orm
    .select()
    .from(opportunityAnalyses)
    .where(eq(opportunityAnalyses.opportunityKey, key))
    .get();
  if (!existing) {
    db.orm.insert(opportunityAnalyses).values({
      opportunityKey: key,
      source: ref.source,
      status: supported ? 'pending' : 'unavailable',
      createdAt: now,
      updatedAt: now,
      extractorVersion: 0,
      failureReason: supported ? null : 'unsupported_source',
    }).onConflictDoNothing().run();
    return;
  }
  if (
    supported &&
    existing.extractorVersion < FACTS_VERSION &&
    ['analysed', 'partial', 'manual_review'].includes(existing.status)
  ) {
    db.orm.update(opportunityAnalyses).set({
      status: 'pending',
      updatedAt: now,
      nextRetryAt: null,
      failureReason: null,
      attemptCount: 0,
      leaseUntil: 0,
    }).where(eq(opportunityAnalyses.opportunityKey, key)).run();
  }
}

/** Reconciles pre-existing opportunities after migrations and extractor-version changes. */
export function backfillAnalysisQueue(db: Database, now: number): number {
  let count = 0;
  const rows = db.orm.select({ key: opportunities.key }).from(opportunities).all();
  for (const { key } of rows) {
    const [source, id] = key.split(':');
    const parsed = referenceSchema.safeParse({ source, id });
    if (!parsed.success) continue;
    const before = db.orm
      .select({ key: opportunityAnalyses.opportunityKey })
      .from(opportunityAnalyses)
      .where(eq(opportunityAnalyses.opportunityKey, key))
      .get();
    enqueueAnalysis(db, parsed.data, now);
    if (!before) count++;
  }
  return count;
}

/** Lets the dashboard requeue one supported vacancy without touching other analyses or manual edits. */
export function requestAnalysis(db: Database, ref: Reference, now: number): void {
  const key = `${ref.source}:${ref.id}`;
  writeTransaction(db, () => {
    const existing = db.orm
      .select({ key: opportunityAnalyses.opportunityKey })
      .from(opportunityAnalyses)
      .where(eq(opportunityAnalyses.opportunityKey, key))
      .get();
    if (!existing) {
      db.orm.insert(opportunityAnalyses).values({
        opportunityKey: key,
        source: ref.source,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        extractorVersion: 0,
        failureReason: null,
        attemptCount: 0,
        nextRetryAt: null,
        leaseUntil: 0,
      }).onConflictDoNothing().run();
      return;
    }
    db.orm.update(opportunityAnalyses).set({
      status: 'pending',
      updatedAt: now,
      nextRetryAt: null,
      failureReason: null,
      attemptCount: 0,
      leaseUntil: 0,
    }).where(eq(opportunityAnalyses.opportunityKey, key)).run();
  });
}

export function analysisSummary(db: Database) {
  const result = {
    pending: 0,
    processing: 0,
    analysed: 0,
    partial: 0,
    failed: 0,
    unavailable: 0,
    retryScheduled: 0,
    manualReview: 0,
  };
  for (const { status } of db.orm.select({ status: opportunityAnalyses.status }).from(opportunityAnalyses).all()) {
    if (status === 'retry_scheduled') result.retryScheduled++;
    else if (status === 'manual_review') result.manualReview++;
    else result[status]++;
  }
  return result;
}

export function scheduleReanalysis(db: Database, mode: 'incomplete' | 'failed', now: number): number {
  return writeTransaction(db, () => {
    const rows = db.orm
      .select({
        key: opportunityAnalyses.opportunityKey,
        source: opportunityAnalyses.source,
        status: opportunityAnalyses.status,
        extractorVersion: opportunityAnalyses.extractorVersion,
        details: opportunities.details,
      })
      .from(opportunityAnalyses)
      .innerJoin(opportunities, eq(opportunities.key, opportunityAnalyses.opportunityKey))
      .all();
    let updated = 0;
    for (const row of rows) {
      if (!canAnalyse(row.source as Reference['source'])) continue;
      const details = detailsSchema.parse(JSON.parse(row.details));
      const eligible =
        mode === 'failed'
          ? row.status === 'failed'
          : row.status === 'partial' ||
            row.extractorVersion < FACTS_VERSION ||
            details.role === null ||
            details.skills.length === 0 ||
            details.seniority === 'UNKNOWN' ||
            details.yearsRequired === null;
      if (!eligible) continue;
      db.orm.update(opportunityAnalyses).set({
        status: 'pending',
        updatedAt: now,
        nextRetryAt: null,
        failureReason: null,
        attemptCount: 0,
        leaseUntil: 0,
      }).where(eq(opportunityAnalyses.opportunityKey, row.key)).run();
      updated++;
    }
    return updated;
  });
}

type ClaimedAnalysis = {
  key: string;
  source: string;
  status: AnalysisQueueStatus;
  attemptCount: number;
  manualFields: string[];
  leaseUntil: number;
};

function claimNext(db: Database, now: number, onlyKey?: string): ClaimedAnalysis | null {
  return writeTransaction(db, () => {
    const lease = db.orm.select().from(analysisQueueSettings).where(eq(analysisQueueSettings.id, 1)).get();
    if (lease && lease.leaseUntil > now) return null;
    if (!lease) db.orm.insert(analysisQueueSettings).values({ id: 1, leaseUntil: 0 }).onConflictDoNothing().run();

    db.orm.update(opportunityAnalyses).set({
      status: 'pending',
      leaseUntil: 0,
      updatedAt: now,
    }).where(and(
      eq(opportunityAnalyses.status, 'processing'),
      lte(opportunityAnalyses.leaseUntil, now),
    )).run();

    const lastSource = lease?.lastSource ?? '';
    const lastIndex = queueSources.indexOf(lastSource as (typeof queueSources)[number]);
    const orderedSources = Array.from({ length: queueSources.length }, (_, offset) =>
      queueSources[(lastIndex + 1 + offset + queueSources.length) % queueSources.length]!,
    );
    const due = or(
      eq(opportunityAnalyses.status, 'pending'),
      and(
        eq(opportunityAnalyses.status, 'retry_scheduled'),
        or(isNull(opportunityAnalyses.nextRetryAt), lte(opportunityAnalyses.nextRetryAt, now)),
      ),
    );
    const target = onlyKey ? and(eq(opportunityAnalyses.opportunityKey, onlyKey), due) : due;
    for (const source of orderedSources) {
      const row = db.orm
        .select()
        .from(opportunityAnalyses)
        .where(and(eq(opportunityAnalyses.source, source), target))
        .orderBy(asc(opportunityAnalyses.createdAt), asc(opportunityAnalyses.opportunityKey))
        .get();
      if (!row) continue;
      const leaseUntil = now + LEASE_MS;
      const attemptCount = row.attemptCount + 1;
      db.orm.update(opportunityAnalyses).set({
        status: 'processing',
        attemptCount,
        lastAnalysisAt: now,
        nextRetryAt: null,
        leaseUntil,
        updatedAt: now,
      }).where(eq(opportunityAnalyses.opportunityKey, row.opportunityKey)).run();
      db.orm.update(analysisQueueSettings).set({ leaseUntil, lastSource: source })
        .where(eq(analysisQueueSettings.id, 1)).run();
      return {
        key: row.opportunityKey,
        source,
        status: 'processing',
        attemptCount,
        manualFields: row.manualFields,
        leaseUntil,
      };
    }
    return null;
  });
}

function sourceReference(key: string): Reference | null {
  const [source, id] = key.split(':');
  const parsed = referenceSchema.safeParse({ source, id });
  return parsed.success ? parsed.data : null;
}

function failureReason(error: unknown): DescriptionFailure {
  if (error instanceof DescriptionFailure) return error;
  return new DescriptionFailure('invalid_response', false);
}

function releaseQueueLease(db: Database, leaseUntil: number): void {
  writeTransaction(db, () =>
    db.orm.update(analysisQueueSettings).set({ leaseUntil: 0 })
      .where(eq(analysisQueueSettings.leaseUntil, leaseUntil)).run(),
  );
}

export async function processAnalysisBatch(
  db: Database,
  now: () => number,
  signal: AbortSignal,
  batchSize = DEFAULT_BATCH_SIZE,
  analyse = analyseForQueue,
  onlyKey?: string,
): Promise<{ processed: number; analysed: number; partial: number; failed: number; remaining: number }> {
  let processed = 0;
  let analysed = 0;
  let partial = 0;
  let failed = 0;
  const limit = Math.max(1, Math.min(5, Math.floor(batchSize)));

  for (let index = 0; index < limit && !signal.aborted; index++) {
    const started = now();
    const claim = claimNext(db, started, onlyKey);
    if (!claim) break;
    const ref = sourceReference(claim.key);
    let result: Awaited<ReturnType<typeof analyseForQueue>> | undefined;
    try {
      if (!ref) throw new DescriptionFailure('unsupported_source', false);
      result = await analyse(ref, signal);
    } catch (error) {
      if (signal.aborted) {
        writeTransaction(db, () => {
          db.orm.update(opportunityAnalyses).set({
            status: 'pending',
            leaseUntil: 0,
            updatedAt: now(),
          }).where(eq(opportunityAnalyses.opportunityKey, claim.key)).run();
        });
        releaseQueueLease(db, claim.leaseUntil);
        break;
      }
      const failure = failureReason(error);
      const retryable = failure.retryable && claim.attemptCount < RETRY_LIMIT;
      const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (claim.attemptCount - 1));
      const requestedDelay = failure.retryAfterMs ?? backoff;
      const delay = Math.max(1_000, Math.min(RETRY_MAX_MS, Math.floor(requestedDelay)));
      const status: AnalysisQueueStatus = retryable
        ? 'retry_scheduled'
        : failure.reason === 'provider_not_found' || failure.reason === 'provider_forbidden' || failure.reason === 'unsupported_source'
          ? 'unavailable'
          : failure.reason === 'empty_description'
            ? 'manual_review'
            : 'failed';
      writeTransaction(db, () => {
        db.orm.update(opportunityAnalyses).set({
          status,
          updatedAt: now(),
          nextRetryAt: retryable ? now() + delay : null,
          failureReason: retryable ? failure.reason : claim.attemptCount >= RETRY_LIMIT ? 'retry_exhausted' : failure.reason,
          leaseUntil: 0,
        }).where(eq(opportunityAnalyses.opportunityKey, claim.key)).run();
      });
      releaseQueueLease(db, claim.leaseUntil);
      if (status === 'failed') failed++;
      else if (status === 'manual_review') partial++;
      processed++;
      continue;
    }

    try {
      signal.throwIfAborted();
      const detailsRow = db.orm.select().from(opportunities).where(eq(opportunities.key, claim.key)).get();
      const analysisRow = db.orm
        .select()
        .from(opportunityAnalyses)
        .where(eq(opportunityAnalyses.opportunityKey, claim.key))
        .get();
      if (!detailsRow || !analysisRow) throw new Error('Analysis queue reference disappeared');
      const details = detailsSchema.parse(JSON.parse(detailsRow.details));
      const merged = mergeHints(details, result.hints, analysisRow.manualFields);
      const state: AnalysisQueueStatus =
        result.coverage === 0 ? 'manual_review' : result.coverage >= 60 ? 'analysed' : 'partial';
      writeTransaction(db, () => {
        db.orm.update(opportunities).set({ details: JSON.stringify(merged) })
          .where(eq(opportunities.key, claim.key)).run();
        db.orm.update(opportunityAnalyses).set({
          status: state,
          updatedAt: now(),
          lastSuccessAt: now(),
          extractorVersion: FACTS_VERSION,
          failureReason: result.descriptionComplete ? null : 'description_too_short',
          coverage: result.coverage,
          leaseUntil: 0,
        }).where(eq(opportunityAnalyses.opportunityKey, claim.key)).run();
      });
      if (state === 'analysed') analysed++;
      else partial++;
      processed++;
    } catch (error) {
      if (!signal.aborted) throw error;
      writeTransaction(db, () => {
        db.orm.update(opportunityAnalyses).set({
          status: 'pending',
          leaseUntil: 0,
          updatedAt: now(),
        }).where(eq(opportunityAnalyses.opportunityKey, claim.key)).run();
      });
      break;
    } finally {
      releaseQueueLease(db, claim.leaseUntil);
    }
  }

  const summary = analysisSummary(db);
  return {
    processed,
    analysed,
    partial,
    failed,
    remaining: summary.pending + summary.retryScheduled + summary.processing,
  };
}

export function manualAnalysisFields(before: Details, after: Details): string[] {
  const fields: string[] = [];
  for (const key of Object.keys(after) as (keyof Details)[]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) fields.push(key);
  }
  return fields;
}
