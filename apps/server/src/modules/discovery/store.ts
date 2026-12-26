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
  type ApplicationManualCheck,
  type ApplicationStateHistoryEntry,
  type Inbox,
  type PreferenceHistoryEntry,
  type Preferences,
  type Reference,
  type Report,
  type State,
} from '@jobfinder/shared';
import { and, asc, desc, eq, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { writeTransaction, type Database } from '../../database/client.ts';
import {
  applicationChecklist as checklistRows,
  applicationStateHistory as stateHistoryRows,
  discoverySettings as settings,
  cvVersions,
  opportunities,
  opportunityAnalyses,
  preferenceHistory as history,
} from '../../database/schema.ts';
import { buildApplicationChecklist } from './application.ts';
import { evaluate } from './match.ts';
import { fetchBoard, type BoardLoadContext, type Lead, type TrackedHimalayas } from './boards.ts';
import { HIMALAYAS_REFRESH_MS } from './himalayas.ts';
import { analysisSummary, enqueueAnalysis } from './analysis-queue.ts';
import { isStaleAnalysis, summarizeReview } from './review.ts';
import { applyFeedback } from './feedback.ts';
import { summarizeSkillGaps } from './gaps.ts';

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
  const manualTicks = new Map<string, { item: ApplicationManualCheck; checkedAt: number }[]>();
  for (const row of db.orm.select().from(checklistRows).all()) {
    const ticks = manualTicks.get(row.opportunityKey) ?? [];
    ticks.push({ item: row.item, checkedAt: row.checkedAt });
    manualTicks.set(row.opportunityKey, ticks);
  }
  const recordedStates = new Map<string, ApplicationStateHistoryEntry[]>();
  for (const row of db.orm
    .select()
    .from(stateHistoryRows)
    .orderBy(desc(stateHistoryRows.changedAt), desc(stateHistoryRows.id))
    .all()) {
    const entries = recordedStates.get(row.opportunityKey) ?? [];
    entries.push({ state: row.state, at: row.changedAt });
    recordedStates.set(row.opportunityKey, entries);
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
      const versions = history.get(row.key) ?? [];
      const state = z.enum(states).parse(row.state);
      const match = evaluate(details, p, evidence);
      const closedAt =
        row.closedAt ?? (row.expiresAt !== null && row.expiresAt <= now ? row.expiresAt : null);
      return {
        ...ref,
        applicationUrl: link({ ...ref, applicationUrl: row.applicationUrl ?? undefined }),
        versions,
        details,
        state,
        checklist: buildApplicationChecklist({
          state,
          match,
          closedAt,
          versions,
          manualTicks: manualTicks.get(row.key) ?? [],
        }),
        stateHistory: recordedStates.get(row.key) ?? [],
        added: row.added,
        published: row.published,
        expiresAt: row.expiresAt,
        verifiedAt: row.verifiedAt,
        closedAt,
        match,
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
    skillGaps: summarizeSkillGaps(items, p, evidence),
    nextDiscoveryAt: p.daily ? nextDailyAt(now, p.dailyTime ?? '07:00') : null,
  };
}
export const PREFERENCE_HISTORY_LIMIT = 50;

export function setPreferences(db: Database, p: Preferences, savedAt = Date.now()) {
  const preferences = JSON.stringify(preferencesSchema.parse(p));
  writeTransaction(db, () => {
    const current = config(db)?.preferences ?? null;
    db.orm
      .insert(settings)
      .values({ id: 1, preferences })
      .onConflictDoUpdate({ target: settings.id, set: { preferences } })
      .run();
    if (current === preferences) return;
    db.orm.insert(history).values({ savedAt, preferences }).run();
    const kept = db.orm
      .select({ id: history.id })
      .from(history)
      .orderBy(desc(history.id))
      .limit(PREFERENCE_HISTORY_LIMIT)
      .all();
    const oldestKept = kept.at(-1)?.id;
    if (kept.length === PREFERENCE_HISTORY_LIMIT && oldestKept !== undefined) {
      db.orm.delete(history).where(lt(history.id, oldestKept)).run();
    }
  });
}

function parsePreferenceSnapshot(raw: string): Preferences | null {
  try {
    const parsed = preferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function preferenceHistory(db: Database, limit = PREFERENCE_HISTORY_LIMIT): PreferenceHistoryEntry[] {
  if (limit <= 0) return [];
  const entries: PreferenceHistoryEntry[] = [];
  const rows = db.orm
    .select()
    .from(history)
    .orderBy(desc(history.savedAt), desc(history.id))
    .limit(PREFERENCE_HISTORY_LIMIT)
    .all();
  for (const row of rows) {
    const preferences = parsePreferenceSnapshot(row.preferences);
    if (!preferences) continue;
    entries.push({ id: row.id, savedAt: row.savedAt, preferences });
    if (entries.length >= limit) break;
  }
  return entries;
}

export function restorePreferences(db: Database, id: number, savedAt = Date.now()): Preferences | null {
  const row = db.orm.select().from(history).where(eq(history.id, id)).get();
  if (!row) return null;
  const preferences = parsePreferenceSnapshot(row.preferences);
  if (!preferences) return null;
  setPreferences(db, preferences, savedAt);
  return preferences;
}

/** Records an explicit manual checklist tick or clears it. Returns false for unknown vacancies. */
export function setChecklistItem(
  db: Database,
  key: string,
  item: ApplicationManualCheck,
  done: boolean,
  checkedAt = Date.now(),
): boolean {
  return writeTransaction(db, () => {
    const current = db.orm
      .select({ key: opportunities.key })
      .from(opportunities)
      .where(eq(opportunities.key, key))
      .get();
    if (!current) return false;
    if (done) {
      db.orm
        .insert(checklistRows)
        .values({ opportunityKey: key, item, checkedAt })
        .onConflictDoNothing()
        .run();
    } else {
      db.orm
        .delete(checklistRows)
        .where(and(eq(checklistRows.opportunityKey, key), eq(checklistRows.item, item)))
        .run();
    }
    return true;
  });
}

/** Appends one explicit state transition. Caller owns the transaction. */
export function recordStateChange(db: Database, key: string, state: State, changedAt: number): void {
  db.orm.insert(stateHistoryRows).values({ opportunityKey: key, state, changedAt }).run();
}

// Caller owns a short transaction. Refresh never overwrites a manual correction or decision.
export function insert(db: Database, leads: Lead[], added: number) {
  let total = 0;
  for (const lead of leads) {
    const { source, id, details, published, jobicyUrl, applicationUrl, expiresAt, closed, closedAt } = lead;
    if (source === 'Jobicy' && !validJobicyUrl(id, jobicyUrl)) throw new Error('Missing canonical link');
    const ref = referenceSchema.parse({ source, id });
    const key = keyOf(ref);
    if (closed) {
      const current = db.orm
        .select({ closedAt: opportunities.closedAt })
        .from(opportunities)
        .where(eq(opportunities.key, key))
        .get();
      if (!current) continue;
      db.orm
        .update(opportunities)
        .set({
          closedAt: current.closedAt ?? closedAt ?? added,
          verifiedAt: added,
        })
        .where(eq(opportunities.key, key))
        .run();
      continue;
    }
    const url = link({ ...ref, jobicyUrl, applicationUrl });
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
        expiresAt: expiresAt ?? null,
      })
      .onConflictDoNothing()
      .run().changes;
    enqueueAnalysis(db, ref, added);
    total += inserted;
    if (!inserted)
      db.orm
        .update(opportunities)
        .set({
          verifiedAt: added,
          closedAt: null,
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        })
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

export type DiscoverOptions = { himalayasApiKey?: string };

export async function discover(
  db: Database,
  now: number,
  signal: AbortSignal,
  load = fetchBoard,
  daily = false,
  options: DiscoverOptions = {},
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
          : board === 'Himalayas'
            ? discoveryConfig?.himalayasChecked == null ||
              now - discoveryConfig.himalayasChecked >= HIMALAYAS_REFRESH_MS
            : true,
    );
    const trackedHimalayas: TrackedHimalayas[] = db.orm
      .select({
        key: opportunities.key,
        expiresAt: opportunities.expiresAt,
        verifiedAt: opportunities.verifiedAt,
      })
      .from(opportunities)
      .where(isNull(opportunities.closedAt))
      .orderBy(asc(opportunities.verifiedAt))
      .all()
      .filter((row) => row.key.startsWith('Himalayas:'))
      .map((row) => ({
        id: row.key.slice('Himalayas:'.length),
        expiresAt: row.expiresAt,
      }));
    const context: BoardLoadContext = {
      now,
      himalayasApiKey: options.himalayasApiKey,
      trackedHimalayas,
    };
    const results = await Promise.allSettled(active.map((b) => load(b, signal, context)));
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
      // Provider expiry is authoritative even when the job is absent from the bounded feed.
      for (const row of db.orm
        .select({ key: opportunities.key, expiresAt: opportunities.expiresAt, closedAt: opportunities.closedAt })
        .from(opportunities)
        .all()) {
        if (row.expiresAt !== null && row.expiresAt <= now && row.closedAt === null) {
          db.orm.update(opportunities).set({ closedAt: row.expiresAt }).where(eq(opportunities.key, row.key)).run();
        }
      }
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
          ...(active.includes('Himalayas') && !failed.includes('Himalayas')
            ? { himalayasChecked: now }
            : {}),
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
