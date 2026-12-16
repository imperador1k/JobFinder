import { detailsSchema, emptyDetails, preferencesSchema, referenceSchema, states } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeTransaction, type Database } from '../database/client.ts';
import { opportunities } from '../database/schema.ts';
import { discover, inbox, insert, keyOf, setPreferences } from '../modules/discovery/store.ts';
import { sendError } from './send-error.ts';

const change = z
  .strictObject({ ref: referenceSchema, details: detailsSchema.optional(), state: z.enum(states).optional() })
  .refine((v) => v.details || v.state);
export function registerDiscovery(app: FastifyInstance, db: Database, now: () => Date) {
  const root = '/api/v1/discovery';
  app.get(root, async () => inbox(db));
  app.post(root + '/search', async (_req, reply) => {
    const report = await discover(db, now().getTime(), AbortSignal.timeout(20000));
    if (!report) return sendError(reply, 409, 'invalid_request', 'Pesquisa em curso.');
    return report;
  });
  app.post(root + '/links', async (req, reply) => {
    const input = z.array(referenceSchema).min(1).max(100).safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Referências inválidas.');
    const leads = input.data.map((r) => ({ ...r, details: emptyDetails, published: null }));
    return { added: writeTransaction(db, () => insert(db, leads, now().getTime())) };
  });
  app.put(root + '/preferences', async (req, reply) => {
    const input = preferencesSchema.safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Verifica as preferências.');
    setPreferences(db, input.data);
    return { ok: true };
  });
  app.patch(root + '/item', async (req, reply) => {
    const input = change.safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Verifica os dados da vaga.');
    const { ref, details, state } = input.data;
    const updated = writeTransaction(db, () =>
      db.orm
        .update(opportunities)
        .set({ state, details: details ? JSON.stringify(details) : undefined })
        .where(eq(opportunities.key, keyOf(ref)))
        .run(),
    );
    if (!updated.changes) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    return { ok: true };
  });
}
