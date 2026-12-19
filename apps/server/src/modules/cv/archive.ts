import { and, eq } from 'drizzle-orm';
import type { Reference } from '@jobfinder/shared';
import type { CvMode } from '@jobfinder/shared';
import type { Database } from '../../database/client.ts';
import { cvVersions } from '../../database/schema.ts';
import { keyOf } from '../discovery/store.ts';

export type ArchiveMeta = {
  status?: 'draft' | 'approved';
  method?: CvMode;
  model?: string;
  templateVersion?: number;
  content?: string;
  explanation?: string;
  profileHash?: string;
};

export function archive(
  db: Database,
  ref: Reference,
  photo: boolean,
  pdf: Buffer,
  meta: ArchiveMeta = {},
) {
  return db.orm
    .insert(cvVersions)
    .values({
      opportunity: keyOf(ref),
      created: Date.now(),
      photo,
      pdf,
      status: meta.status ?? 'approved',
      method: meta.method ?? 'local',
      model: meta.model ?? null,
      templateVersion: meta.templateVersion ?? 2,
      content: meta.content ?? null,
      explanation: meta.explanation ?? null,
      profileHash: meta.profileHash ?? null,
    })
    .returning({
      id: cvVersions.id,
      created: cvVersions.created,
      photo: cvVersions.photo,
      status: cvVersions.status,
      method: cvVersions.method,
      model: cvVersions.model,
      templateVersion: cvVersions.templateVersion,
    })
    .get();
}
export function archived(db: Database, ref: Reference, id: number) {
  return db.orm
    .select()
    .from(cvVersions)
    .where(and(eq(cvVersions.id, id), eq(cvVersions.opportunity, keyOf(ref))))
    .get();
}
