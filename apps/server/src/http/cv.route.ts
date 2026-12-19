import { archive, archived } from '../modules/cv/archive.ts';
import { join } from 'node:path';
import { referenceSchema } from '@jobfinder/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../database/client.ts';
import { GROQ_MODEL } from '../modules/cv/groq.ts';
import { Overflow, renderPdf } from '../modules/cv/render.ts';
import { inbox, keyOf } from '../modules/discovery/store.ts';
import { sendError } from './send-error.ts';

const input = z.strictObject({ ref: referenceSchema, photo: z.boolean(), groq: z.boolean().optional() });

export function registerCv(app: FastifyInstance, db: Database, dataDir: string) {
  let rendering = false;
  app.post('/api/v1/cv/download', async (req, reply) => {
    const parsed = z.strictObject({ ref: referenceSchema, id: z.int().positive() }).safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Referência inválida.');
    const { ref, id } = parsed.data;
    const saved = archived(db, ref, id);
    if (!saved) return sendError(reply, 404, 'not_found', 'CV não encontrado para esta vaga.');
    return reply
      .type('application/pdf')
      .header(
        'Content-Disposition',
        `attachment; filename="CV-${ref.source}-${ref.id}-v${id}${saved.photo ? '-photo' : ''}.pdf"`,
      )
      .send(saved.pdf);
  });
  app.post('/api/v1/cv', async (req, reply) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Referência inválida.');
    if (rendering) return sendError(reply, 409, 'invalid_request', 'Já existe um CV em preparação.');
    const { ref, photo } = parsed.data;
    const item = inbox(db).items.find((o) => keyOf(o) === keyOf(ref));
    if (!item) return sendError(reply, 404, 'not_found', 'Vaga desconhecida.');
    rendering = true;
    let macroGroq = false;
    try {
      const folder = join(dataDir, 'cv');
      const pdf = parsed.data.groq
        ? await renderPdf(folder, item, photo, (used) => {
            macroGroq = used;
            reply.header('X-CV-Selection', used ? 'groq' : 'local');
          })
        : await renderPdf(folder, item, photo);
      const version = archive(db, ref, photo, pdf, {
        status: 'approved',
        method: macroGroq ? 'groq_selection' : 'local',
        ...(macroGroq ? { model: GROQ_MODEL } : {}),
        templateVersion: 2,
      });
      return reply
        .header('X-CV-Version', JSON.stringify(version))
        .type('application/pdf')
        .header(
          'Content-Disposition',
          `attachment; filename="CV-${ref.source}-${ref.id}${photo ? '-photo' : ''}.pdf"`,
        )
        .send(pdf);
    } catch (error) {
      // Never forward errors from the profile parser, filesystem or browser.
      if (error instanceof Overflow)
        return sendError(reply, 422, 'invalid_request', 'O CV ultrapassa uma página A4. Encurta o perfil.');
      return sendError(
        reply,
        500,
        'internal_error',
        'Preenche «O meu CV» e verifica a fotografia e a instalação do Chromium.',
      );
    } finally {
      rendering = false;
    }
  });
}
