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
export async function analyse(ref: Reference) {
  const { source, id } = referenceSchema.parse(ref);
  if (!canAnalyse(source)) throw Error();
  const gh = greenhouse.some((b) => b === source);
  const endpoint = gh
    ? 'https://boards-api.greenhouse.io/v1/boards/' + source.toLowerCase() + '/jobs/' + id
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
  const facts = extractFacts({ title: '', description });
  return hintsSchema.parse({
    skills: facts.technologies,
    experience: facts.experienceYears,
    conditions: facts.workRequirements,
    models: facts.workModelsInText,
  });
}
