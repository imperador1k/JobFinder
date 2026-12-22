import {
  boards,
  deriveCandidateMatchingEvidence,
  type CandidateProfile,
  link,
  type CvVersion,
  validJobicyUrl,
  defaults,
  detailsSchema,
  preferencesSchema,
  referenceSchema,
  states,
  type Inbox,
  type Preferences,
  type Reference,
  type Report,
} from '@jobfinder/shared';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeTransaction, type Database } from '../../database/client.ts';
import { discoverySettings as settings, cvVersions, opportunities, opportunityAnalyses } from '../../database/schema.ts';
import { evaluate } from './match.ts';
import { fetchBoard, type Lead } from './boards.ts';
import { analysisSummary, enqueueAnalysis } from './analysis-queue.ts';
import { isStaleAnalysis, summarizeReview } from './review.ts';
import { applyFeedback } from './feedback.ts';

export const keyOf = ({ source, id }: Reference) => source + ':' + id;
const config = (db: Database) => db.orm.select().from(settings).get();
const reportSchema = z.strictObject({
  added: z.int().nonnegative(),
  failed: z.array(z.enum(boards)),
  at: z.int(),
  attempted: z.int().nonnegative().optional(),
  successful: z.int().nonnegative().optional(),
  duplicate: z.int().nonnegative().optional(),
  durationMs: z.int().nonnegative().optional(),
  received: z.int().nonnegative().optional(),
  existing: z.int().nonnegative().optional(),
  sourcesAttempted: z.array(z.string()).optional(),
  sourcesSuccessful: z.array(z.string()).optional(),
});
function preferences(json?: string | null): Preferences {
  return json ? preferencesSchema.parse(JSON.parse(json)) : defaults;
}
function nextDailyAt(now: number, dailyTime: string): number {
  const parts = lisbon.formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const [hour, minute] = dailyTime.split(':').map(Number);
  const offsetDays = value('hour') * 60 + value('minute') >= hour! * 60 + minute! ? 1 : 0;
  const target = new Date(Date.UTC(value('year'), value('month') - 1, value('day') + offsetDays, hour!, minute!));
  const localTarget = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), hour!, minute!);
  let timestamp = localTarget;
  for (let attempt = 0; attempt < 3; attempt++) {
    const observed = lisbon.formatToParts(timestamp);
    const observedValue = (type: Intl.DateTimeFormatPartTypes) =>
      Number(observed.find((part) => part.type === type)?.value ?? 0);
    timestamp +=
      localTarget -
      Date.UTC(
        observedValue('year'),
        observedValue('month') - 1,
        observedValue('day'),
        observedValue('hour'),
        observedValue('minute'),
      );
  }
  return timestamp;
}

export function inbox(db: Database, candidate?: CandidateProfile, now = Date.now()): Inbox {
  const cfg = config(db);
  const p = preferences(cfg?.preferences);
  const evidence = candidate ? deriveCandidateMatchingEvidence(candidate) : undefined;
  const analysisRows = new Map(
    db.orm.select().from(opportunityAnalyses).all().map((row) => [row.opportunityKey, row]),
  );
  const history = new Map<string, CvVersion[]>();
  const {
    id: versionId,
    created,
    photo,
    opportunity,
    status,
    method,
    model,
    templateVersion,
  } = cvVersions;
  for (const { key, ...metadata } of db.orm
    .select({ key: opportunity, id: versionId, created, photo, status, method, model, templateVersion })
    .from(cvVersions)
    .orderBy(desc(versionId))
    .all()) {
    const versions = history.get(key) ?? [];
    versions.push(metadata);
    history.set(key, versions);
  }
  const baseItems = db.orm
    .select()
    .from(opportunities)
    .all()
    .map((row) => {
      const [source, id] = row.key.split(':');
      const details = detailsSchema.parse(JSON.parse(row.details));
      const ref = {
        ...referenceSchema.parse({ source, id }),
        ...(source === 'Jobicy' && validJobicyUrl(id!, row.jobicyUrl) ? { jobicyUrl: row.jobicyUrl } : {}),
      };
      return {
        ...ref,
        applicationUrl: link({ ...ref, applicationUrl: row.applicationUrl ?? undefined }),
        versions: history.get(row.key) ?? [],
        details,
        state: z.enum(states).parse(row.state),
        added: row.added,
        published: row.published,
        verifiedAt: row.verifiedAt,
        closedAt: row.closedAt,
        match: evaluate(details, p, evidence),
        analysis: analysisRows.has(row.key)
          ? {
              status: analysisRows.get(row.key)!.status,
              lastAttemptAt: analysisRows.get(row.key)!.lastAnalysisAt,
              lastSuccessAt: analysisRows.get(row.key)!.lastSuccessAt,
              attemptCount: analysisRows.get(row.key)!.attemptCount,
              nextRetryAt: analysisRows.get(row.key)!.nextRetryAt,
              extractorVersion: analysisRows.get(row.key)!.extractorVersion,
              failureReason: analysisRows.get(row.key)!.failureReason,
              coverage: analysisRows.get(row.key)!.coverage,
              manualInformationSupplied: analysisRows.get(row.key)!.manualInformation,
              stale: isStaleAnalysis(
                analysisRows.get(row.key)!.status,
                analysisRows.get(row.key)!.extractorVersion,
              ),
            }
          : undefined,
      };
    });
  const analysis = analysisSummary(db);
  const { items, summary: feedback } = applyFeedback(baseItems);
  return {
    preferences: p,
    items,
    report: cfg?.report ? reportSchema.parse(JSON.parse(cfg.report)) : null,
    analysis,
    review: summarizeReview(items, p, analysis, now),
    feedback,
    nextDiscoveryAt: p.daily ? nextDailyAt(now, p.dailyTime ?? '07:00') : null,
  };
}
export function setPreferences(db: Database, p: Preferences) {
  const preferences = JSON.stringify(preferencesSchema.parse(p));
  writeTransaction(db, () =>
    db.orm
      .insert(settings)
      .values({ id: 1, preferences })
      .onConflictDoUpdate({ target: settings.id, set: { preferences } })
      .run(),
  );
}

// Caller owns a short transaction. Refresh never overwrites a manual correction or decision.
export function insert(db: Database, leads: Lead[], added: number) {
  let total = 0;
  for (const { source, id, details, published, jobicyUrl, applicationUrl } of leads) {
    if (source === 'Jobicy' && !validJobicyUrl(id, jobicyUrl)) throw new Error('Missing canonical link');
    const ref = referenceSchema.parse({ source, id });
    const url = link({ ...ref, jobicyUrl, applicationUrl });
    const key = keyOf(ref);
    const inserted = db.orm
      .insert(opportunities)
      .values({
        applicationUrl: url,
        jobicyUrl: source === 'Jobicy' ? jobicyUrl : null,
        key,
        details: JSON.stringify(detailsSchema.parse(details)),
        published,
        added,
        verifiedAt: added,
        closedAt: null,
      })
      .onConflictDoNothing()
      .run().changes;
    enqueueAnalysis(db, ref, added);
    total += inserted;
    if (!inserted)
      db.orm
        .update(opportunities)
        .set({ verifiedAt: added, closedAt: null })
        .where(eq(opportunities.key, key))
        .run();
    // A user may paste a complete link after discovery supplied only the ID.
    // A later search must not replace that address with the shorter one.
    if (!inserted && applicationUrl && url !== link({ ...ref, jobicyUrl })) {
      db.orm.update(opportunities).set({ applicationUrl: url }).where(eq(opportunities.key, key)).run();
    }
  }
  return total;
}

const lisbon = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export function due(now: number, last?: number, dailyTime = '07:00') {
  const parts = lisbon.formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const date = `${value('year')}-${value('month')}-${value('day')}`;
  const minuteNow = Number(value('hour')) * 60 + Number(value('minute'));
  const [hour, minute] = dailyTime.split(':').map(Number);
  const scheduled = hour! * 60 + minute!;
  const lastDate = last
    ? (() => {
        const lastParts = lisbon.formatToParts(last);
        const lastValue = (type: Intl.DateTimeFormatPartTypes) =>
          lastParts.find((part) => part.type === type)?.value ?? '';
        return `${lastValue('year')}-${lastValue('month')}-${lastValue('day')}`;
      })()
    : null;
  const lastParts = last ? lisbon.formatToParts(last) : [];
  const lastMinute =
    Number(lastParts.find((part) => part.type === 'hour')?.value ?? -1) * 60 +
    Number(lastParts.find((part) => part.type === 'minute')?.value ?? -1);
  const lastSatisfiesSchedule = lastDate === date && lastMinute >= scheduled;
  return minuteNow >= scheduled && !lastSatisfiesSchedule;
}
export function dailyDue(db: Database, now: number) {
  const cfg = config(db);
  const p = preferences(cfg?.preferences);
  const manualSatisfiesDaily = p.manualSearchSatisfiesDaily;
  const lastSuccessfulSearch = manualSatisfiesDaily
    ? (cfg?.report ? JSON.parse(cfg.report).at : undefined)
    : cfg?.dailyCompletedAt ?? undefined;
  return (
    !!cfg &&
    cfg.leaseUntil <= now &&
    p.daily &&
    due(now, lastSuccessfulSearch, p.dailyTime ?? '07:00')
  );
}

export async function discover(
  db: Database,
  now: number,
  signal: AbortSignal,
  load = fetchBoard,
  daily = false,
): Promise<Report | null> {
  const startedAt = Date.now();
  const lease = now + 60000;
  const acquired = writeTransaction(db, () => {
    if ((config(db)?.leaseUntil ?? 0) > now || (daily && !dailyDue(db, now))) return false;
    db.orm
      .insert(settings)
      .values({ id: 1, leaseUntil: lease })
      .onConflictDoUpdate({ target: settings.id, set: { leaseUntil: lease } })
      .run();
    return true;
  });
  if (!acquired) return null;
  try {
    const discoveryConfig = config(db);
    const active = boards.filter((board) =>
      board === 'Jobicy'
        ? discoveryConfig?.jobicyChecked == null || now - discoveryConfig.jobicyChecked >= 3600000
        : board === 'Remotive'
          ? discoveryConfig?.remotiveChecked == null || now - discoveryConfig.remotiveChecked >= 25200000
          : true,
    );
    const results = await Promise.allSettled(active.map((b) => load(b, signal)));
    signal.throwIfAborted();
    const rows = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const failed = active.filter((_, i) => results[i]?.status === 'rejected');
    return writeTransaction(db, () => {
      if (config(db)?.leaseUntil !== lease) return null;
      const unique = [...new Map(rows.map((lead) => [keyOf(lead), lead])).values()];
      const existing = unique.filter((lead) =>
        db.orm.select({ key: opportunities.key }).from(opportunities).where(eq(opportunities.key, keyOf(lead))).get(),
      ).length;
      const duplicate = rows.length - unique.length + existing;
      const added = insert(db, unique, now);
      const report = {
        at: now,
        attempted: active.length,
        successful: active.length - failed.length,
        added,
        duplicate,
        failed,
        durationMs: Math.max(0, Date.now() - startedAt),
        received: rows.length,
        existing,
        sourcesAttempted: active,
        sourcesSuccessful: active.filter((_, i) => results[i]?.status === 'fulfilled'),
      };
      db.orm
        .update(settings)
        .set({
          report: JSON.stringify(report),
          leaseUntil: 0,
          ...(daily ? { dailyCompletedAt: now } : {}),
          ...(active.includes('Jobicy') && !failed.includes('Jobicy') ? { jobicyChecked: now } : {}),
          ...(active.includes('Remotive') && !failed.includes('Remotive') ? { remotiveChecked: now } : {}),
        })
        .where(eq(settings.id, 1))
        .run();
      return report;
    });
  } finally {
    if (config(db)?.leaseUntil === lease)
      writeTransaction(db, () =>
        db.orm.update(settings).set({ leaseUntil: 0 }).where(eq(settings.leaseUntil, lease)).run(),
      );
  }
}
