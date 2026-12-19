import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CV_MODES,
  CV_TEMPLATE_VERSION,
  cvContentSchema,
  cvExplanationSchema,
  referenceSchema,
  type CvExplanation,
  type CvMode,
  type Opportunity,
} from '@jobfinder/shared';
import { archive } from '../modules/cv/archive.ts';
import { buildCvContent, eligibleProjects } from '../modules/cv/content.ts';
import { GROQ_MODEL, assistedDraft, chooseProjects } from '../modules/cv/groq.ts';
import {
  InvalidProfileError,
  MissingPhoto,
  Overflow,
  loadProfile,
  readPhoto,
  renderContentPdf,
} from '../modules/cv/render.ts';
import { inbox, keyOf } from '../modules/discovery/store.ts';
import type { Database } from '../database/client.ts';
import { sendError } from './send-error.ts';

const prepareInput = z.strictObject({
  ref: referenceSchema,
  photo: z.boolean(),
  mode: z.enum(CV_MODES).optional(),
  regenerate: z.boolean().optional(),
});
const previewInput = z.strictObject({
  ref: referenceSchema,
  photo: z.boolean(),
  content: cvContentSchema,
  explanation: cvExplanationSchema.optional(),
});
const approveInput = z.strictObject({
  ref: referenceSchema,
  photo: z.boolean(),
  content: cvContentSchema,
  explanation: cvExplanationSchema,
  profileHash: z.string().trim().max(128).optional(),
});

function sendCvError(reply: Parameters<typeof sendError>[0], error: unknown) {
  if (error instanceof Overflow) {
    return sendError(
      reply,
      422,
      'invalid_request',
      'O CV ultrapassa uma página A4. Encurta o resumo, as competências ou os projetos.',
    );
  }
  if (error instanceof MissingPhoto) {
    return sendError(
      reply,
      422,
      'invalid_request',
      'Não existe fotografia guardada. Carrega uma fotografia em «O meu CV» ou gera sem foto.',
    );
  }
  if (error instanceof InvalidProfileError) {
    return sendError(
      reply,
      422,
      'invalid_request',
      'Preenche e guarda «O meu CV» corretamente antes de preparar o CV.',
    );
  }
  return sendError(
    reply,
    500,
    'internal_error',
    'Não foi possível gerar o CV. Verifica a instalação do Chromium e tenta novamente.',
  );
}

function profileHashOf(profile: unknown): string {
  return createHash('sha256').update(JSON.stringify(profile)).digest('hex');
}

function addFitNotes(explanation: CvExplanation, adjustments: string[]): CvExplanation {
  if (!adjustments.length) return explanation;
  return {
    ...explanation,
    adjustments: [...explanation.adjustments, ...adjustments].slice(0, 30),
    summary:
      explanation.summary +
      ` Para caber numa página foram feitos ${adjustments.length} ajuste(s) de conteúdo, indicados abaixo.`,
  };
}

async function prepareDraft(
  folder: string,
  item: Opportunity,
  profile: Awaited<ReturnType<typeof loadProfile>>,
  mode: CvMode,
) {
  const details = { role: item.details.role, skills: item.details.skills };
  const key = keyOf(item);
  let built = buildCvContent(profile, details, key, { method: 'local' });
  let method: CvMode = 'local';
  let model: string | undefined;
  const canUseGroq = (item.source as string) !== 'ITJobs';

  if (mode === 'groq_selection' && canUseGroq) {
    const selected = await chooseProjects(folder, eligibleProjects(profile), details);
    if (selected?.length) {
      const order = selected.map((project) => project.id);
      built = buildCvContent(profile, details, key, {
        method: 'groq_selection',
        model: GROQ_MODEL,
        projectOrder: order,
      });
      method = 'groq_selection';
      model = GROQ_MODEL;
    } else {
      built.explanation.notes.push(
        'A Groq não devolveu uma seleção válida; foi usada a seleção local determinística.',
      );
    }
  } else if (mode === 'groq_assisted' && canUseGroq) {
    const draft = await assistedDraft(folder, profile, details, built.content);
    if (draft) {
      built = {
        content: draft.content,
        explanation: {
          ...built.explanation,
          method: 'groq_assisted',
          model: draft.model,
          summary:
            'Rascunho com redação assistida pela Groq, limitada aos factos aprovados do perfil. Revê e aprova antes de usar. ' +
            built.explanation.summary,
        },
      };
      method = 'groq_assisted';
      model = draft.model;
    } else {
      built.explanation.notes.push(
        'A Groq não devolveu uma redação válida ou segura; foi usado o texto aprovado do perfil.',
      );
    }
  } else if (mode !== 'local' && !canUseGroq) {
    built.explanation.notes.push(
      'Esta vaga é de uma fonte cujos dados não são enviados para a Groq; foi usada a seleção local.',
    );
  }
  return { ...built, method, model };
}

export function registerCvStructured(app: FastifyInstance, db: Database, dataDir: string) {
  let rendering = false;
  const folder = join(dataDir, 'cv');

  async function findItem(ref: { source: string; id: string }): Promise<Opportunity | undefined> {
    return inbox(db).items.find((o) => keyOf(o) === keyOf(ref as never));
  }

  app.post('/api/v1/cv/prepare', async (req, reply) => {
    const parsed = prepareInput.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Pedido de CV inválido.');
    if (rendering) return sendError(reply, 409, 'invalid_request', 'Já existe um CV em preparação.');
    const item = await findItem(parsed.data.ref);
    if (!item) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    rendering = true;
    try {
      const profile = await loadProfile(folder);
      const photo = await readPhoto(folder, parsed.data.photo);
      const prepared = await prepareDraft(folder, item, profile, parsed.data.mode ?? 'local');
      const result = await renderContentPdf(profile, prepared.content, photo);
      const explanation = addFitNotes(prepared.explanation, result.adjustments);
      return {
        content: result.content,
        explanation,
        status: 'draft',
        method: prepared.method,
        ...(prepared.model ? { model: prepared.model } : {}),
        pdfBase64: result.pdf.toString('base64'),
        profileHash: profileHashOf(profile),
        photo: parsed.data.photo,
      };
    } catch (error) {
      return sendCvError(reply, error);
    } finally {
      rendering = false;
    }
  });

  app.post('/api/v1/cv/preview', async (req, reply) => {
    const parsed = previewInput.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Conteúdo do CV inválido.');
    if (rendering) return sendError(reply, 409, 'invalid_request', 'Já existe um CV em preparação.');
    const item = await findItem(parsed.data.ref);
    if (!item) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    rendering = true;
    try {
      const profile = await loadProfile(folder);
      const photo = await readPhoto(folder, parsed.data.photo);
      const details = { role: item.details.role, skills: item.details.skills };
      const fallback = buildCvContent(profile, details, keyOf(item), { method: 'local' }).explanation;
      const explanation = parsed.data.explanation ?? {
        ...fallback,
        summary: 'Pré-visualização de conteúdo editado apenas para esta vaga. ' + fallback.summary,
      };
      const result = await renderContentPdf(profile, parsed.data.content, photo);
      const adjusted = addFitNotes(explanation, result.adjustments);
      return {
        content: result.content,
        explanation: adjusted,
        status: 'draft',
        method: adjusted.method,
        ...(adjusted.model ? { model: adjusted.model } : {}),
        pdfBase64: result.pdf.toString('base64'),
        profileHash: profileHashOf(profile),
        photo: parsed.data.photo,
      };
    } catch (error) {
      return sendCvError(reply, error);
    } finally {
      rendering = false;
    }
  });

  app.post('/api/v1/cv/approve', async (req, reply) => {
    const parsed = approveInput.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Conteúdo do CV inválido.');
    if (rendering) return sendError(reply, 409, 'invalid_request', 'Já existe um CV em preparação.');
    const { ref, photo: withPhoto, content, explanation, profileHash } = parsed.data;
    const item = await findItem(ref);
    if (!item) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    rendering = true;
    try {
      const profile = await loadProfile(folder);
      const currentHash = profileHashOf(profile);
      if (profileHash && profileHash !== currentHash) {
        return sendError(
          reply,
          409,
          'invalid_request',
          'O perfil mudou desde a pré-visualização. Gera uma nova pré-visualização antes de aprovar.',
        );
      }
      const photo = await readPhoto(folder, withPhoto);
      const result = await renderContentPdf(profile, content, photo);
      const finalExplanation = addFitNotes(explanation, result.adjustments);
      const version = archive(db, ref, withPhoto, result.pdf, {
        status: 'approved',
        method: finalExplanation.method,
        ...(finalExplanation.model ? { model: finalExplanation.model } : {}),
        templateVersion: CV_TEMPLATE_VERSION,
        content: JSON.stringify(result.content),
        explanation: JSON.stringify(finalExplanation),
        profileHash: currentHash,
      });
      return reply
        .header('X-CV-Version', JSON.stringify(version))
        .type('application/pdf')
        .header(
          'Content-Disposition',
          `attachment; filename="CV-${ref.source}-${ref.id}-v${version.id}${withPhoto ? '-photo' : ''}.pdf"`,
        )
        .send(result.pdf);
    } catch (error) {
      return sendCvError(reply, error);
    } finally {
      rendering = false;
    }
  });
}
