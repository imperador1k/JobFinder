import { eq } from 'drizzle-orm';
import { type Database, writeTransaction } from './client.ts';
import { processHeartbeats } from './schema.ts';

export function recordHeartbeat(db: Database, name: 'worker', now: Date): void {
  writeTransaction(db, () => {
    db.orm
      .insert(processHeartbeats)
      .values({ name, beatAt: now })
      .onConflictDoUpdate({ target: processHeartbeats.name, set: { beatAt: now } })
      .run();
  });
}

export function readHeartbeat(db: Database, name: 'worker'): Date | null {
  const row = db.orm.select().from(processHeartbeats).where(eq(processHeartbeats.name, name)).get();
  return row?.beatAt ?? null;
}
