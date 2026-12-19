import {
  boards,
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

export const keyOf = ({ source, id }: Reference) => source + ':' + id;
const config = (db: Database) => db.orm.select().from(settings).get();
const reportSchema = z.strictObject({
  added: z.int().nonnegative(),
  failed: z.array(z.enum(boards)),
  at: z.int(),
});
function preferences(json?: string | null): Preferences {
  return json ? preferencesSchema.parse(JSON.parse(json)) : defaults;
}
export function inbox(db: Database): Inbox {
  const cfg = config(db);
  const p = preferences(cfg?.preferences);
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
        match: evaluate(details, p),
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
      })
      .onConflictDoNothing()
      .run().changes;
    total += inserted;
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
export function due(now: number, last?: number) {
  const today = lisbon.format(now);
  return Number(today.slice(-2)) >= 7 && (!last || lisbon.format(last).slice(0, 10) < today.slice(0, 10));
}
export function dailyDue(db: Database, now: number) {
  const cfg = config(db);
  return (
    !!cfg &&
    cfg.leaseUntil <= now &&
    preferences(cfg.preferences).daily &&
    due(now, cfg.report ? JSON.parse(cfg.report).at : undefined)
  );
}

export async function discover(
  db: Database,
  now: number,
  signal: AbortSignal,
  load = fetchBoard,
  daily = false,
): Promise<Report | null> {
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
    const failed = active.filter((_, i) => results[i]?.status === 'rejected');
    return writeTransaction(db, () => {
      if (config(db)?.leaseUntil !== lease) return null;
      const report = { at: now, added: insert(db, rows, now), failed };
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
