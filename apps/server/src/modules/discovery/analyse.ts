import {
  ashby,
  canAnalyse,
  greenhouse,
  hintsSchema,
  referenceSchema,
  type Details,
  type Hints,
  type Reference,
} from '@jobfinder/shared';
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
const ashbyBoard = z.object({
  jobs: z.array(z.object({
    id: z.string(),
    descriptionPlain: body.nullish(),
    descriptionHtml: body.nullish(),
  })).max(5000),
});
const jobicy = z.object({
  jobs: z.array(z.object({ id: z.int().positive(), jobDescription: body })).max(1),
});

export type AnalysisFailureReason =
  | 'unsupported_source'
  | 'provider_not_found'
  | 'provider_forbidden'
  | 'provider_rate_limited'
  | 'provider_unavailable'
  | 'invalid_response'
  | 'empty_description'
  | 'description_too_short'
  | 'retry_exhausted';

export class DescriptionFailure extends Error {
  constructor(
    readonly reason: AnalysisFailureReason,
    readonly retryable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(reason);
    this.name = 'DescriptionFailure';
  }
}

const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_ASHBY_BYTES = 5_000_000;
const ASHBY_CACHE_MS = 120_000;
const ashbyCache = new Map<string, { expiresAt: number; descriptions: Map<string, string> }>();

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function requestJson(url: string, signal: AbortSignal, maxBytes = MAX_RESPONSE_BYTES): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new DescriptionFailure('provider_unavailable', true);
  }
  if (!response.ok) {
    if (response.status === 404 || response.status === 410)
      throw new DescriptionFailure('provider_not_found', false);
    if (response.status === 401 || response.status === 403)
      throw new DescriptionFailure('provider_forbidden', false);
    if (response.status === 429)
      throw new DescriptionFailure('provider_rate_limited', true, retryAfterMs(response.headers.get('retry-after')));
    if (response.status >= 500)
      throw new DescriptionFailure('provider_unavailable', true, retryAfterMs(response.headers.get('retry-after')));
    throw new DescriptionFailure('invalid_response', false);
  }
  if (!response.body) throw new DescriptionFailure('invalid_response', false);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new DescriptionFailure('invalid_response', false);
    }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new DescriptionFailure('invalid_response', false);
  }
}

function ashbyName(source: string): string {
  return source === 'EverAI' ? 'everai' : source === 'Zego' ? 'zego' : 'ashby';
}

async function ashbyDescriptions(source: string, signal: AbortSignal): Promise<Map<string, string>> {
  const cached = ashbyCache.get(source);
  if (cached && cached.expiresAt > Date.now()) return cached.descriptions;
  const url =
    'https://api.ashbyhq.com/posting-api/job-board/' + ashbyName(source) + '?includeCompensation=false';
  const parsed = ashbyBoard.safeParse(await requestJson(url, signal, MAX_ASHBY_BYTES));
  if (!parsed.success) throw new DescriptionFailure('invalid_response', false);
  const descriptions = new Map<string, string>();
  for (const row of parsed.data.jobs) {
    const text = row.descriptionPlain?.trim() || (row.descriptionHtml ? htmlToText(row.descriptionHtml) : '');
    if (text) descriptions.set(row.id, text);
  }
  ashbyCache.set(source, { expiresAt: Date.now() + ASHBY_CACHE_MS, descriptions });
  return descriptions;
}

// Fetch only through a provider's public posting API. A source URL is never followed.
export async function readDescription(ref: Reference, signal: AbortSignal = new AbortController().signal): Promise<string> {
  const { source, id } = referenceSchema.parse(ref);
  if (!canAnalyse(source)) throw new DescriptionFailure('unsupported_source', false);

  let description = '';
  if (greenhouse.some((board) => board === source)) {
    const endpoint =
      'https://boards-api.greenhouse.io/v1/boards/' +
      (source === 'Talkdesk' ? 'talkdesk2' : source.toLowerCase()) +
      '/jobs/' +
      id;
    const parsed = green.safeParse(await requestJson(endpoint, signal));
    if (!parsed.success || String(parsed.data.id) !== id) throw new DescriptionFailure('invalid_response', false);
    description = htmlToText(parsed.data.content);
  } else if (ashby.some((board) => board === source)) {
    description = (await ashbyDescriptions(source, signal)).get(id) ?? '';
    if (!description) throw new DescriptionFailure('provider_not_found', false);
  } else if (source === 'Jobicy') {
    const parsed = jobicy.safeParse(
      await requestJson('https://jobicy.com/api/jobs?jobId=' + encodeURIComponent(id), signal),
    );
    if (!parsed.success) throw new DescriptionFailure('invalid_response', false);
    const row = parsed.data.jobs[0];
    if (!row || String(row.id) !== id) throw new DescriptionFailure('provider_not_found', false);
    description = htmlToText(row.jobDescription);
  } else {
    const endpoint = 'https://api.smartrecruiters.com/v1/companies/' + source + '/postings/' + id;
    const parsed = smart.safeParse(await requestJson(endpoint, signal));
    if (!parsed.success || parsed.data.id !== id || parsed.data.active === false)
      throw new DescriptionFailure('invalid_response', false);
    const sections = parsed.data.jobAd.sections;
    description = [sections.qualifications, sections.jobDescription, sections.additionalInformation]
      .map((value) => htmlToText(value?.text ?? ''))
      .join('\n');
  }
  if (!description.trim()) throw new DescriptionFailure('empty_description', false);
  return description;
}

function hintsFromDescription(description: string): Hints {
  const facts = extractFacts({ title: '', description });
  return hintsSchema.parse({
    skills: facts.technologies,
    experience: facts.experienceYears,
    experienceRequirements: facts.experienceRequirements,
    conditions: facts.workRequirements,
    models: facts.workModelsInText,
  });
}

export async function analyse(ref: Reference, signal?: AbortSignal): Promise<Hints> {
  return hintsFromDescription(await readDescription(ref, signal));
}

export async function analyseForQueue(ref: Reference, signal: AbortSignal) {
  const description = await readDescription(ref, signal);
  const hints = hintsFromDescription(description);
  const descriptionComplete = description.trim().length >= 300;
  const indicators = [
    hints.skills.length > 0,
    hints.experienceRequirements.length > 0,
    hints.conditions.length > 0,
    hints.models.length > 0,
    descriptionComplete,
  ];
  return {
    hints,
    coverage: Math.round((indicators.filter(Boolean).length / indicators.length) * 100),
    descriptionComplete,
  };
}

export function mergeHints(
  details: Details,
  hints: Hints,
  manualFields: readonly string[] = [],
): Details {
  const protectedField = (field: string) => manualFields.includes(field);
  const next = { ...details };
  if (!protectedField('skills'))
    next.skills = [...new Set([...details.skills, ...hints.skills.map(({ code }) => code)])].sort();
  if (!protectedField('experienceRequirements')) {
    const unique = new Map(
      [...details.experienceRequirements, ...hints.experienceRequirements].map((item) => [
        `${item.area}:${item.min}:${item.max ?? 'x'}:${item.requirement}`,
        item,
      ]),
    );
    next.experienceRequirements = [...unique.values()].sort((a, b) => {
      const left = `${a.area}:${String(a.min).padStart(2, '0')}:${a.max ?? 'x'}:${a.requirement}`;
      const right = `${b.area}:${String(b.min).padStart(2, '0')}:${b.max ?? 'x'}:${b.requirement}`;
      return left < right ? -1 : left > right ? 1 : 0;
    });
  }
  if (!protectedField('yearsRequired') && next.yearsRequired === null) {
    const required = hints.experienceRequirements
      .filter(({ requirement }) => requirement === 'REQUIRED')
      .map(({ min }) => min);
    if (required.length) next.yearsRequired = Math.max(...required);
    else if (!hints.experienceRequirements.length && hints.experience) next.yearsRequired = hints.experience.min;
  }
  if (!protectedField('hours') && next.hours === 'unknown') {
    if (hints.conditions.includes('SHIFT_WORK')) next.hours = 'rotating';
    else if (hints.conditions.includes('NIGHT_WORK')) next.hours = 'night';
    else if (hints.conditions.includes('ON_CALL')) next.hours = 'regular_on_call';
  }
  if (!protectedField('model') && next.model === 'unknown' && hints.models.length === 1) {
    next.model = hints.models[0] === 'REMOTE'
      ? 'remote'
      : hints.models[0] === 'HYBRID'
        ? 'hybrid'
        : 'on_site';
  }
  return next;
}
