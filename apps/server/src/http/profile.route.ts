import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  candidateProfileSchema,
  legacyProfileSchema,
  normalizeHandle,
  parseProfile,
  type CandidateProfile,
} from '@jobfinder/shared';
import { clearAiCache } from '../modules/cv/groq.ts';
import { sendError } from './send-error.ts';

const isLegacyShape = (raw: unknown): boolean =>
  typeof raw === 'object' &&
  raw !== null &&
  !('version' in raw) &&
  'headlines' in raw &&
  'name' in raw;

const photoInput = z.strictObject({
  data: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Fotografia inválida.'),
});
const MAX_PHOTO_BYTES = 1_500_000;

export function registerProfile(app: FastifyInstance, dataDir: string) {
  const folder = join(dataDir, 'cv');
  const path = join(folder, 'profile.json');
  const photoPath = join(folder, 'photo.jpg');

  app.get('/api/v1/profile', async (_req, reply) => {
    try {
      const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
      if (isLegacyShape(raw)) {
        const strict = legacyProfileSchema.safeParse(raw);
        if (strict.success) return { profile: strict.data };
        // A legacy file may contain a pasted profile URL; normalize it on read instead of locking the editor.
        const relaxed: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
        for (const kind of ['github', 'linkedin'] as const) {
          const value = relaxed[kind];
          if (typeof value === 'string') {
            const normalized = normalizeHandle(value, kind);
            if (normalized) relaxed[kind] = normalized;
          }
        }
        return { profile: legacyProfileSchema.parse(relaxed) };
      }
      return { profile: candidateProfileSchema.parse(raw) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { profile: null };
      return sendError(
        reply,
        500,
        'internal_error',
        'O ficheiro de perfil guardado não é válido. Corrige-o ou guarda novamente em «O meu CV».',
      );
    }
  });

  app.put('/api/v1/profile', async (req, reply) => {
    // Legacy profiles keep their exact legacy shape so existing data remains compatible.
    const parsed = isLegacyShape(req.body)
      ? legacyProfileSchema.safeParse(req.body)
      : candidateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .slice(0, 3)
        .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
        .join(' · ');
      return sendError(reply, 400, 'invalid_request', detail || 'Verifica os campos do perfil.');
    }
    const temp = join(folder, randomUUID() + '.tmp');
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(temp, JSON.stringify(parsed.data, null, 2), { flag: 'wx', mode: 0o600 });
      await rename(temp, path);
      clearAiCache();
      return { ok: true };
    } catch {
      await unlink(temp).catch(() => {});
      return sendError(reply, 500, 'internal_error', 'Não foi possível guardar o perfil.');
    }
  });

  app.get('/api/v1/profile/photo', async (_req, _reply) => {
    try {
      await readFile(photoPath);
      return { exists: true };
    } catch {
      return { exists: false };
    }
  });

  app.put('/api/v1/profile/photo', { bodyLimit: 3 * 1024 * 1024 }, async (req, reply) => {
    const parsed = photoInput.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Fotografia inválida.');
    let bytes: Buffer;
    try {
      bytes = Buffer.from(parsed.data.data, 'base64');
    } catch {
      return sendError(reply, 400, 'invalid_request', 'Fotografia inválida.');
    }
    if (
      bytes.length < 4 ||
      bytes.length > MAX_PHOTO_BYTES ||
      bytes[0] !== 0xff ||
      bytes[1] !== 0xd8 ||
      bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff ||
      bytes.at(-1) !== 0xd9
    ) {
      return sendError(reply, 400, 'invalid_request', 'Envia uma fotografia JPEG até 1,5 MB.');
    }
    const temp = join(folder, randomUUID() + '.photo.tmp');
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
      await rename(temp, photoPath);
      return { ok: true };
    } catch {
      await unlink(temp).catch(() => {});
      return sendError(reply, 500, 'internal_error', 'Não foi possível guardar a fotografia.');
    }
  });

  app.delete('/api/v1/profile/photo', async (_req, reply) => {
    try {
      await unlink(photoPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        return sendError(reply, 500, 'internal_error', 'Não foi possível remover a fotografia.');
      }
    }
    return { ok: true };
  });
}

export function parseStoredProfile(raw: unknown): CandidateProfile {
  return parseProfile(raw);
}
