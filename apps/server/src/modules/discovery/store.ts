import {
  boards,
  canAnalyse,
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
import { discoverySettings as settings, cvVersions, opportunities } from '../../database/schema.ts';
import { evaluate } from './match.ts';
import { fetchBoard, type Lead } from './boards.ts';
import { analyse, mergeHints } from './analyse.ts';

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
});
function preferences(json?: string | null): Preferences {
  return json ? preferencesSchema.parse(JSON.parse(json)) : defaults;
}
export function inbox(db: Database, candidate?: CandidateProfile): Inbox {
  const cfg = config(db);
  const p = preferences(cfg?.preferences);
  const evidence = candidate ? deriveCandidateMatchingEvidence(candidate) : undefined;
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
  const items = db.orm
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
      };
    });
  return { preferences: p, items, report: cfg?.report ? reportSchema.parse(JSON.parse(cfg.report)) : null };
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
  return minuteNow >= scheduled && lastDate !== date;
}
export function dailyDue(db: Database, now: number) {
  const cfg = config(db);
  const p = preferences(cfg?.preferences);
  return (
    !!cfg &&
    cfg.leaseUntil <= now &&
    p.daily &&
    due(now, cfg.report ? JSON.parse(cfg.report).at : undefined, p.dailyTime ?? '07:00')
  );
}

export async function discover(
  db: Database,
  now: number,
  signal: AbortSignal,
  load = fetchBoard,
  daily = false,
  enrich = false,
  analyseLead = analyse,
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
    const last = config(db)?.jobicyChecked;
    const active = boards.filter((b) => b !== 'Jobicy' || last == null || now - last >= 3600000);
    const results = await Promise.allSettled(active.map((b) => load(b, signal)));
    signal.throwIfAborted();
    const rows = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (enrich) {
      const unique = new Map(rows.map((lead) => [keyOf(lead), lead]));
      const candidates = [...unique.values()].filter((lead) => canAnalyse(lead.source)).slice(0, 12);
      const enriched = await Promise.all(
        candidates.map(async (lead) => {
          const exists = db.orm
            .select({ key: opportunities.key })
            .from(opportunities)
            .where(eq(opportunities.key, keyOf(lead)))
            .get();
          if (exists) return lead;
          try {
            const hints = await analyseLead({ source: lead.source, id: lead.id });
            return { ...lead, details: mergeHints(lead.details, hints) };
          } catch {
            return lead;
          }
        }),
      );
      const enrichedKeys = new Set(enriched.map(keyOf));
      const remaining = rows.filter((lead) => !enrichedKeys.has(keyOf(lead)));
      rows.splice(0, rows.length, ...remaining, ...enriched);
    }
    const failed = active.filter((_, i) => results[i]?.status === 'rejected');
    return writeTransaction(db, () => {
      if (config(db)?.leaseUntil !== lease) return null;
      const duplicate = rows.filter((lead) =>
        db.orm.select({ key: opportunities.key }).from(opportunities).where(eq(opportunities.key, keyOf(lead))).get(),
      ).length;
      const added = insert(db, rows, now);
      const report = {
        at: now,
        attempted: active.length,
        successful: active.length - failed.length,
        added,
        duplicate,
        failed,
        durationMs: Math.max(0, Date.now() - startedAt),
      };
      db.orm
        .update(settings)
        .set({
          report: JSON.stringify(report),
          leaseUntil: 0,
          ...(active.includes('Jobicy') && !failed.includes('Jobicy') ? { jobicyChecked: now } : {}),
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
