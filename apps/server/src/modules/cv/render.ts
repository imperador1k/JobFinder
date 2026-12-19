import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  candidateProfileSchema,
  parseProfile,
  type CandidateProfile,
  type CvContent,
  type CvEntry,
  type Details,
  type Opportunity,
} from '@jobfinder/shared';
import { keyOf } from '../discovery/store.ts';
import { buildCvContent, eligibleProjects } from './content.ts';
import { GROQ_MODEL, chooseProjects } from './groq.ts';
import { templateHtml } from './template.ts';

export class Overflow extends Error {
  override name = 'Overflow';
}
export class MissingPhoto extends Error {
  override name = 'MissingPhoto';
}
export class InvalidProfileError extends Error {
  override name = 'InvalidProfileError';
}

const A4_HEIGHT_PX = (297 * 96) / 25.4;

/** Reads profile.json as either the current structured profile or a legacy profile. */
export async function loadProfile(folder: string): Promise<CandidateProfile> {
  try {
    return parseProfile(JSON.parse(await readFile(join(folder, 'profile.json'), 'utf8')));
  } catch (error) {
    throw new InvalidProfileError('Perfil de CV inválido ou inexistente.', { cause: error });
  }
}

export async function readPhoto(folder: string, withPhoto: boolean): Promise<Buffer | undefined> {
  if (!withPhoto) return undefined;
  try {
    return await readFile(join(folder, 'photo.jpg'));
  } catch {
    throw new MissingPhoto('Não existe fotografia guardada em «O meu CV».');
  }
}

/** Deterministic, bounded reductions used only when the approved content exceeds one A4 page. */
export function shrinkContent(input: CvContent): { content: CvContent; adjustment?: string } {
  const content = structuredClone(input);
  const label = (entry: CvEntry) => entry.title;
  // 1. Keep the most relevant entries first: remove extra entries beyond three.
  if (content.entries.length > 3) {
    const removed = content.entries.pop()!;
    return { content, adjustment: `Projeto/experiência retirado por falta de espaço: ${label(removed)}.` };
  }
  // 2. Shorten supported bullets, last entry first, never below one bullet.
  for (let i = content.entries.length - 1; i >= 0; i--) {
    const entry = content.entries[i]!;
    if (entry.bullets.length > 1) {
      entry.bullets.pop();
      return { content, adjustment: `Último ponto retirado de ${label(entry)} para caber numa página.` };
    }
  }
  // 3. Remove less important optional blocks in a fixed order.
  if (content.skills.length > 1) {
    const removed = content.skills.pop()!;
    return { content, adjustment: `Grupo de competências retirado por falta de espaço: ${removed.label}.` };
  }
  if (content.languages.length > 0) {
    const removed = content.languages.pop()!;
    return { content, adjustment: `Idioma retirado por falta de espaço: ${removed.name}.` };
  }
  if (content.education.length > 0) {
    const removed = content.education.pop()!;
    return { content, adjustment: `Formação retirada por falta de espaço: ${removed.degree}.` };
  }
  if (content.entries.length > 1) {
    const removed = content.entries.pop()!;
    return { content, adjustment: `Projeto/experiência retirado por falta de espaço: ${label(removed)}.` };
  }
  const lastEntry = content.entries.at(-1);
  if (lastEntry && lastEntry.bullets.length > 0) {
    lastEntry.bullets.pop();
    return { content, adjustment: `Ponto retirado de ${label(lastEntry)} para caber numa página.` };
  }
  if (lastEntry && content.entries.length > 0) {
    content.entries.pop();
    return { content, adjustment: `Projeto/experiência retirado por falta de espaço: ${label(lastEntry)}.` };
  }
  if (content.skills.length > 0) {
    const removed = content.skills.pop()!;
    // Trim the last comma-separated item before dropping the group entirely.
    const parts = removed.text.split(',').map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) {
      content.skills.push({ ...removed, text: parts.slice(0, -1).join(', ') });
      return { content, adjustment: `Competência retirada de ${removed.label} por falta de espaço.` };
    }
    return { content, adjustment: `Grupo de competências retirado por falta de espaço: ${removed.label}.` };
  }
  if (content.summary) {
    const sentences = content.summary.split(/(?<=[.!?])\s+/);
    if (sentences.length > 1) {
      const shortened = sentences.slice(0, -1).join(' ');
      content.summary = shortened;
      return { content, adjustment: 'Última frase do resumo retirada para caber numa página.' };
    }
    if (content.summary.length > 160) {
      content.summary = content.summary.slice(0, 157).replace(/\s+\S*$/, '') + '…';
      return { content, adjustment: 'Resumo encurtado para caber numa página.' };
    }
  }
  return { content };
}

/** Renders the fixed HTML template and reduces content deterministically until it fits one A4 page. */
export async function renderContentPdf(
  profile: CandidateProfile,
  initial: CvContent,
  photo?: Buffer,
): Promise<{ pdf: Buffer; content: CvContent; adjustments: string[] }> {
  const validated = candidateProfileSchema.parse(profile);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true, serviceWorkers: 'block' });
    await page.route('**/*', (route) => route.abort());
    let content = structuredClone(initial);
    const adjustments: string[] = [];
    for (let attempt = 0; attempt < 80; attempt++) {
      const html = templateHtml(validated, content, photo);
      await page.setContent(html);
      await page.emulateMedia({ media: 'print' });
      await page.evaluate('document.fonts.ready');
      const height = (await page.locator('main').boundingBox())?.height;
      if (!height) throw new Error('CV layout could not be measured.');
      if (height <= A4_HEIGHT_PX + 0.5) {
        const pdf = await page.pdf({
          format: 'A4',
          printBackground: true,
          preferCSSPageSize: true,
          tagged: true,
        });
        return { pdf: Buffer.from(pdf), content, adjustments };
      }
      const next = shrinkContent(content);
      if (!next.adjustment) throw new Overflow('O CV ultrapassa uma página A4 mesmo após reduzir conteúdo.');
      content = next.content;
      adjustments.push(next.adjustment);
    }
    throw new Overflow('Não foi possível reduzir o CV para uma página A4.');
  } finally {
    await browser.close();
  }
}

/** Compatibility renderer used by the legacy direct-download endpoint and existing tests. */
export async function renderPdf(
  folder: string,
  item: Opportunity,
  withPhoto: boolean,
  report?: (used: boolean) => void,
) {
  const profile = await loadProfile(folder);
  const photo = await readPhoto(folder, withPhoto);
  const key = keyOf(item);
  const details: Pick<Details, 'role' | 'skills'> = {
    role: item.details.role,
    skills: item.details.skills,
  };
  let selection: CandidateProfile['projects'] | undefined;
  // ITJobs data must never be sent to Groq.
  if (report && (item.source as string) !== 'ITJobs') {
    selection = await chooseProjects(folder, eligibleProjects(profile), details);
  }
  report?.(Boolean(selection));
  const { content } = buildCvContent(profile, details, key, {
    method: selection ? 'groq_selection' : 'local',
    ...(selection ? { model: GROQ_MODEL } : {}),
    ...(selection ? { projectOrder: selection.map((project) => project.id) } : {}),
  });
  const result = await renderContentPdf(profile, content, photo);
  return result.pdf;
}
