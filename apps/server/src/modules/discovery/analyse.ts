import { canAnalyse, greenhouse, hintsSchema, referenceSchema, type Reference } from '@jobfinder/shared';
import { z } from 'zod';
import { extractFacts } from '../facts/extract-facts.ts';
import { htmlToText } from '../sources/html-to-text.ts';

const body = z.string().max(250000);
const section = z.object({ text: body }).nullish();
const smart = z.object({
  id: z.string(),
  active: z.boolean().optional(),
  jobAd: z.object({
    sections: z.object({
      qualifications: section,
      jobDescription: section,
      additionalInformation: section,
    }),
  }),
});
const green = z.object({ id: z.int().positive(), content: body });

// Fetch by allowlisted source and numeric id only. Never follow a supplied URL.
export async function readDescription(ref: Reference): Promise<string> {
  const { source, id } = referenceSchema.parse(ref);
  if (!canAnalyse(source)) throw Error();
  const gh = greenhouse.some((b) => b === source);
  const endpoint = gh
    ? 'https://boards-api.greenhouse.io/v1/boards/' +
      (source === 'Talkdesk' ? 'talkdesk2' : source.toLowerCase()) +
      '/jobs/' +
      id
    : 'https://api.smartrecruiters.com/v1/companies/' + source + '/postings/' + id;
  const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(9000) });
  if (!response.ok || !response.body) throw Error();
  const decoder = new TextDecoder();
  let raw = '',
    bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 1000000) throw Error();
    raw += decoder.decode(chunk, { stream: true });
  }
  const input: unknown = JSON.parse(raw + decoder.decode());
  let description: string;
  if (gh) {
    const row = green.parse(input);
    if (String(row.id) !== id) throw Error();
    description = htmlToText(row.content);
  } else {
    const row = smart.parse(input);
    if (row.id !== id || row.active === false) throw Error();
    const s = row.jobAd.sections;
    description = [s.qualifications, s.jobDescription, s.additionalInformation]
      .map((v) => htmlToText(v?.text ?? ''))
      .join('\n');
  }
  if (!description.trim()) throw Error();
  return description;
}

export async function analyse(ref: Reference) {
  const description = await readDescription(ref);
  const facts = extractFacts({ title: '', description });
  return hintsSchema.parse({
    skills: facts.technologies,
    experience: facts.experienceYears,
    conditions: facts.workRequirements,
    models: facts.workModelsInText,
  });
}

export function mergeHints(details: import('@jobfinder/shared').Details, hints: import('@jobfinder/shared').Hints): import('@jobfinder/shared').Details {
  const skills = [...new Set([...details.skills, ...hints.skills.map(({ code }) => code)])].sort();
  const experience = hints.experience?.min;
  const next = { ...details, skills };
  if (next.yearsRequired === null || (experience !== undefined && experience > next.yearsRequired))
    next.yearsRequired = experience ?? null;
  if (hints.conditions.includes('SHIFT_WORK')) next.hours = 'rotating';
  if (hints.conditions.includes('NIGHT_WORK')) next.hours = 'night';
  if (hints.conditions.includes('ON_CALL') && next.hours !== 'night' && next.hours !== 'rotating')
    next.hours = 'regular_on_call';
  if (next.model === 'unknown') {
    if (hints.models.length === 1) next.model = hints.models[0] === 'REMOTE'
      ? 'remote'
      : hints.models[0] === 'HYBRID'
        ? 'hybrid'
        : 'on_site';
  }
  return next;
}
