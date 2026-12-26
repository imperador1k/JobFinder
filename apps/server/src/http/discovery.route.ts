import { analyse, readDescription } from '../modules/discovery/analyse.ts';
import {
  APPLICATION_MANUAL_CHECKS,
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
import { buildCoverLetter } from '../modules/cv/cover-letter.ts';
import { assessVacancy } from '../modules/cv/groq.ts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeTransaction, type Database } from '../database/client.ts';
import { opportunities, opportunityAnalyses } from '../database/schema.ts';
import {
  discover,
  inbox,
  insert,
  keyOf,
  preferenceHistory,
  recordStateChange,
  restorePreferences,
  setChecklistItem,
  setPreferences,
} from '../modules/discovery/store.ts';
import {
  manualAnalysisFields,
  processAnalysisBatch,
  requestAnalysis,
  scheduleReanalysis,
} from '../modules/discovery/analysis-queue.ts';
import { loadHimalayasKey } from '../modules/discovery/himalayas.ts';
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
  app.post(root + '/search', async (req, reply) => {
    const himalayas = await loadHimalayasKey(dataDir);
    if (himalayas.state === 'invalid') {
      req.log.warn({ reason: himalayas.reason }, 'Himalayas configuration invalid; using unkeyed requests');
    }
    const report = await discover(
      db,
      now().getTime(),
      AbortSignal.timeout(20000),
      undefined,
      false,
      { himalayasApiKey: himalayas.state === 'enabled' ? himalayas.apiKey : undefined },
    );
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
    setPreferences(db, input.data, now().getTime());
    return { ok: true };
  });
  app.get(root + '/preferences/history', async () => ({ items: preferenceHistory(db) }));
  app.post(root + '/preferences/restore', async (req, reply) => {
    const input = z.strictObject({ id: z.int().positive() }).safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Versão de preferências inválida.');
    const restored = restorePreferences(db, input.data.id, now().getTime());
    if (!restored) return sendError(reply, 404, 'not_found', 'Versão de preferências desconhecida.');
    return { ok: true, preferences: restored };
  });
  app.post(root + '/cover-letter', async (req, reply) => {
    const input = z.strictObject({ ref: referenceSchema }).safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Pedido de carta inválido.');
    const item = inbox(db).items.find((candidate) => keyOf(candidate) === keyOf(input.data.ref));
    if (!item) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    if (!item.details.role)
      return sendError(reply, 422, 'invalid_request', 'Confirma a função da vaga antes de gerar a carta.');
    let raw: string;
    try {
      raw = await readFile(join(dataDir, 'cv', 'profile.json'), 'utf8');
    } catch {
      return sendError(reply, 422, 'invalid_request', 'Guarda primeiro o perfil aprovado em «O meu CV».');
    }
    let profile: CandidateProfile;
    try {
      profile = parseProfile(JSON.parse(raw));
    } catch {
      return sendError(
        reply,
        422,
        'invalid_request',
        'Preenche e guarda «O meu CV» corretamente antes de gerar a carta.',
      );
    }
    const draft = buildCoverLetter(profile, item);
    if (!draft)
      return sendError(reply, 422, 'invalid_request', 'Confirma a função da vaga antes de gerar a carta.');
    return draft;
  });
  app.patch(root + '/checklist', async (req, reply) => {
    const input = z
      .strictObject({
        ref: referenceSchema,
        item: z.enum(APPLICATION_MANUAL_CHECKS),
        done: z.boolean(),
      })
      .safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Pedido de checklist inválido.');
    const updated = setChecklistItem(
      db,
      keyOf(input.data.ref),
      input.data.item,
      input.data.done,
      now().getTime(),
    );
    if (!updated) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    return { ok: true };
  });
  app.patch(root + '/item', async (req, reply) => {
    const input = change.safeParse(req.body);
    if (!input.success) return sendError(reply, 400, 'invalid_request', 'Verifica os dados da vaga.');
    const { ref, details, state, closed } = input.data;
    const updated = writeTransaction(db, () => {
      const current = db.orm.select().from(opportunities).where(eq(opportunities.key, keyOf(ref))).get();
      if (!current) return false;
      const at = now().getTime();
      const set: Partial<typeof opportunities.$inferInsert> = {
        state,
        details: details ? JSON.stringify(details) : undefined,
        closedAt: closed === true ? at : closed === false ? null : undefined,
        // An explicit manual reopen also overrides an automatic provider expiry.
        expiresAt:
          closed === false && current.expiresAt !== null && current.expiresAt <= at ? null : undefined,
      };
      db.orm.update(opportunities).set(set).where(eq(opportunities.key, keyOf(ref))).run();
      if (state && state !== current.state) recordStateChange(db, keyOf(ref), state, at);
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
              updatedAt: at,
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
