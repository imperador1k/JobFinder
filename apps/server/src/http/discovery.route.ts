import { analyse, readDescription } from '../modules/discovery/analyse.ts';
import {
  link,
  canAnalyse,
  canAnalyseWithAi,
  detailsSchema,
  emptyDetails,
  preferencesSchema,
  referenceSchema,
  states,
  parseProfile,
  type CandidateProfile,
} from '@jobfinder/shared';
import { assessVacancy } from '../modules/cv/groq.ts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeTransaction, type Database } from '../database/client.ts';
import { opportunities, opportunityAnalyses } from '../database/schema.ts';
import { discover, inbox, insert, keyOf, setPreferences } from '../modules/discovery/store.ts';
import {
  manualAnalysisFields,
  processAnalysisBatch,
  requestAnalysis,
  scheduleReanalysis,
} from '../modules/discovery/analysis-queue.ts';
import { sendError } from './send-error.ts';

const change = z
  .strictObject({
    ref: referenceSchema,
    details: detailsSchema.optional(),
    state: z.enum(states).optional(),
    closed: z.boolean().optional(),
  })
  .refine((v) => v.details || v.state || v.closed !== undefined);
export function registerDiscovery(app: FastifyInstance, db: Database, now: () => Date, dataDir: string) {
  const root = '/api/v1/discovery';
  app.get(root, async () => {
    let candidate: CandidateProfile | undefined;
    try {
      candidate = parseProfile(JSON.parse(await readFile(join(dataDir, 'cv', 'profile.json'), 'utf8')));
    } catch {
      candidate = undefined;
    }
    return inbox(db, candidate, now().getTime());
  });
  app.post(root + '/search', async (_req, reply) => {
    const report = await discover(db, now().getTime(), AbortSignal.timeout(20000));
    if (!report) return sendError(reply, 409, 'invalid_request', 'Pesquisa em curso.');
    return report;
  });
  app.post(root + '/analyse-pending', async (req, reply) => {
    try {
      return await processAnalysisBatch(db, () => now().getTime(), AbortSignal.timeout(20000));
    } catch (error) {
      req.log.error({ err: error }, 'Analysis batch failed');
      return sendError(reply, 500, 'internal_error', 'Não foi possível processar a fila de análise.');
    }
  });
  app.post(root + '/reanalyse-incomplete', async () => ({
    queued: scheduleReanalysis(db, 'incomplete', now().getTime()),
  }));
  app.post(root + '/retry-failed', async () => ({
    queued: scheduleReanalysis(db, 'failed', now().getTime()),
  }));
  app.post(root + '/analyse', async (req, reply) => {
    const ref = referenceSchema.safeParse(req.body);
    if (!ref.success || !canAnalyse(ref.data.source))
      return sendError(reply, 400, 'invalid_request', 'Fonte não suportada.');
    const exists = db.orm
      .select({ key: opportunities.key })
      .from(opportunities)
      .where(eq(opportunities.key, keyOf(ref.data)))
      .get();
    if (!exists) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    try {
      return await analyse(ref.data);
    } catch {
      return sendError(
        reply,
        502,
        'internal_error',
        'Descrição indisponível. Confirma os dados no anúncio original.',
      );
    }
  });
  app.post(root + '/analyse-item', async (req, reply) => {
    const input = z.strictObject({ ref: referenceSchema }).safeParse(req.body);
    if (!input.success || !canAnalyse(input.data.ref.source))
      return sendError(reply, 400, 'invalid_request', 'Esta fonte não permite análise local da descrição.');
    const key = keyOf(input.data.ref);
    const exists = db.orm
      .select({ key: opportunities.key })
      .from(opportunities)
      .where(eq(opportunities.key, key))
      .get();
    if (!exists) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    try {
      const at = now().getTime();
      requestAnalysis(db, input.data.ref, at);
      return await processAnalysisBatch(db, () => now().getTime(), AbortSignal.timeout(20000), 1, undefined, key);
    } catch (error) {
      req.log.error({ err: error }, 'Requested analysis failed');
      return sendError(reply, 502, 'internal_error', 'Não foi possível analisar a descrição agora.');
    }
  });
  app.post(root + '/analyse-ai', async (req, reply) => {
    const ref = referenceSchema.safeParse(req.body);
    if (!ref.success || !canAnalyseWithAi(ref.data.source))
      return sendError(reply, 400, 'invalid_request', 'Fonte não suportada.');
    const exists = db.orm
      .select({ key: opportunities.key })
      .from(opportunities)
      .where(eq(opportunities.key, keyOf(ref.data)))
      .get();
    if (!exists) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    try {
      const [description, raw] = await Promise.all([
        readDescription(ref.data),
        readFile(join(dataDir, 'cv', 'profile.json'), 'utf8').catch(() => null),
      ]);
      if (!raw) return sendError(reply, 422, 'invalid_request', 'Guarda primeiro o perfil aprovado em «O meu CV».');
      const profile = parseProfile(JSON.parse(raw));
      const assessment = await assessVacancy(join(dataDir, 'cv'), profile, description);
      if (!assessment)
        return sendError(reply, 502, 'internal_error', 'A IA não respondeu de forma válida. Usa a avaliação local.');
      return assessment;
    } catch {
      return sendError(reply, 502, 'internal_error', 'Descrição ou perfil indisponíveis.');
    }
  });
  app.post(root + '/links', async (req, reply) => {
    const manual = z
      .strictObject({
        source: z.string(),
        id: z.string(),
        applicationUrl: z.string().max(500).optional(),
        jobicyUrl: z.string().max(300).optional(),
      })
      .transform((item, ctx) => {
        const parsed = referenceSchema.safeParse({ source: item.source, id: item.id });
        if (parsed.success) {
          const ref = { ...parsed.data, applicationUrl: item.applicationUrl, jobicyUrl: item.jobicyUrl };
          try {
            if (
              (ref.source === 'Jobicy' || !ref.jobicyUrl) &&
              (!ref.applicationUrl || link(ref) === ref.applicationUrl)
            ) {
              link(ref);
              return ref;
            }
          } catch {
            /* Missing or untrusted Jobicy address */
          }
        }
        ctx.addIssue({ code: 'custom', message: 'Invalid reference' });
        return z.NEVER;
      });
    const input = z.array(manual).min(1).max(100).safeParse(req.body);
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
    const { ref, details, state, closed } = input.data;
    const updated = writeTransaction(db, () => {
      const current = db.orm.select().from(opportunities).where(eq(opportunities.key, keyOf(ref))).get();
      if (!current) return false;
      const set: Partial<typeof opportunities.$inferInsert> = {
        state,
        details: details ? JSON.stringify(details) : undefined,
        closedAt: closed === true ? now().getTime() : closed === false ? null : undefined,
      };
      db.orm.update(opportunities).set(set).where(eq(opportunities.key, keyOf(ref))).run();
      if (details) {
        const previous = detailsSchema.parse(JSON.parse(current.details));
        const changed = manualAnalysisFields(previous, details);
        if (changed.length) {
          const queue = db.orm
            .select()
            .from(opportunityAnalyses)
            .where(eq(opportunityAnalyses.opportunityKey, keyOf(ref)))
            .get();
          if (queue) {
            const manualFields = [...new Set([...queue.manualFields, ...changed])].sort();
            db.orm.update(opportunityAnalyses).set({
              manualFields,
              manualInformation: manualFields.length > 0,
              updatedAt: now().getTime(),
            }).where(eq(opportunityAnalyses.opportunityKey, keyOf(ref))).run();
          }
        }
      }
      return true;
    });
    if (!updated) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    return { ok: true };
  });
}
