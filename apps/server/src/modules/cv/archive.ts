import { and, eq } from 'drizzle-orm';
import type { Reference } from '@jobfinder/shared';
import type { Database } from '../../database/client.ts';
import { cvVersions } from '../../database/schema.ts';
import { keyOf } from '../discovery/store.ts';

export function archive(db: Database, ref: Reference, photo: boolean, pdf: Buffer) {
  return db.orm
    .insert(cvVersions)
    .values({ opportunity: keyOf(ref), created: Date.now(), photo, pdf })
    .returning({ id: cvVersions.id, created: cvVersions.created, photo: cvVersions.photo })
    .get();
}
export function archived(db: Database, ref: Reference, id: number) {
  return db.orm
    .select()
    .from(cvVersions)
    .where(and(eq(cvVersions.id, id), eq(cvVersions.opportunity, keyOf(ref))))
    .get();
}
