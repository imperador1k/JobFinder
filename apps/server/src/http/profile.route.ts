import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { profileSchema } from '@jobfinder/shared';
import { sendError } from './send-error.ts';

export function registerProfile(app: FastifyInstance, dataDir: string) {
  const folder = join(dataDir, 'cv');
  const path = join(folder, 'profile.json');
  app.get('/api/v1/profile', async (_req, reply) => {
    try {
      return { profile: profileSchema.parse(JSON.parse(await readFile(path, 'utf8'))) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { profile: null };
      return sendError(reply, 500, 'internal_error', 'Verifica o ficheiro de perfil existente.');
    }
  });
  app.put('/api/v1/profile', async (req, reply) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'invalid_request', 'Verifica os campos do perfil.');
    const temp = join(folder, randomUUID() + '.tmp');
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(temp, JSON.stringify(parsed.data, null, 2), { flag: 'wx', mode: 0o600 });
      await rename(temp, path);
      return { ok: true };
    } catch {
      await unlink(temp).catch(() => {});
      return sendError(reply, 500, 'internal_error', 'Não foi possível guardar o perfil.');
    }
  });
}
