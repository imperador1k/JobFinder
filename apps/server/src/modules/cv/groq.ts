import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import {
  ROLES,
  TECHNOLOGIES,
  type CandidateProfile,
  type CvContent,
  type Details,
} from '@jobfinder/shared';
import { techLabel } from './content.ts';
// Groq retired llama-3.1-8b-instant (shutdown 2026-08-16); openai/gpt-oss-20b is the documented replacement.
export const GROQ_MODEL = 'openai/gpt-oss-20b';
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const tag = z.union([z.enum(ROLES), z.enum(TECHNOLOGIES)]);
const facts = z.strictObject({
  role: z.enum(ROLES).nullable(),
  skills: z.array(z.enum(TECHNOLOGIES)).max(100),
  projects: z.array(z.array(tag).max(40)).min(2).max(30),
});
const response = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().max(16_000) }) }))
    .length(1),
});

async function loadKey(folder: string): Promise<string> {
  const envKey = process.env.GROQ_API_KEY?.trim();
  if (envKey) return envKey;
  return parseEnv(await readFile(join(folder, '.env.groq'), 'utf8')).GROQ_API_KEY?.trim() ?? '';
}

async function callGroq(
  folder: string,
  body: Record<string, unknown>,
  attempts = 1,
  timeoutMs = 8000,
): Promise<unknown | undefined> {
  let key: string;
  try {
    key = await loadKey(folder);
  } catch {
    return undefined;
  }
  if (!key) return undefined;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: GROQ_MODEL, temperature: 0, ...body }),
      });
      // Handle rate limits and transient server failures without exposing response bodies or the key.
      if (res.status === 429 || res.status >= 500) {
        if (attempt + 1 < attempts) {
          await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
          continue;
        }
        return undefined;
      }
      if (!res.ok) return undefined;
      return response.parse(await res.json());
    } catch {
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
        continue;
      }
      return undefined;
    }
  }
  return undefined;
}

// Only send controlled codes. Even a valid response cannot supply text to the PDF.
export async function chooseProjects<T extends { tags: string[] }>(
  folder: string,
  projects: T[],
  details: Pick<Details, 'role' | 'skills'>,
): Promise<T[] | undefined> {
  if (!details.role && !details.skills.length) return;
  try {
    const input = facts.parse({
      role: details.role,
      skills: details.skills,
      projects: projects.map((p) => p.tags),
    });
    const count = Math.min(4, projects.length);
    const json = await callGroq(folder, {
      max_completion_tokens: 512,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Rank projects by relevance to the job role and skills. Prefer complementary evidence. Return JSON {"order":[...]} with exactly ${count} distinct zero-based project indices, best first.`,
        },
        { role: 'user', content: JSON.stringify(input) },
      ],
    });
    if (!json) return;
    const text = response.parse(json).choices[0]!.message.content;
    const { order } = z
      .strictObject({
        order: z
          .array(
            z
              .int()
              .min(0)
              .max(projects.length - 1),
          )
          .length(count),
      })
      .parse(JSON.parse(text));
    if (new Set(order).size !== count) return;
    return order.map((i) => projects[i]!);
  } catch {
    // Includes missing configuration, timeouts, rate limits and invalid model output.
    return;
  }
}

const assistedResponseSchema = z.strictObject({
  summary: z.string().trim().min(1).max(900).optional(),
  entries: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(80),
        bullets: z.array(z.string().trim().min(1).max(500)).min(1).max(6),
      }),
    )
    .max(7)
    .default([]),
});

export type AssistedDraft = { content: CvContent; model: string };

export type VacancyAssessment = {
  verdict: 'excellent' | 'good' | 'stretch' | 'incompatible' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  seniority: string;
  strengths: string[];
  gaps: string[];
  questions: string[];
  explanation: string;
};

const vacancyAssessmentSchema = z.strictObject({
  verdict: z.enum(['excellent', 'good', 'stretch', 'incompatible', 'unknown']),
  confidence: z.enum(['high', 'medium', 'low']),
  seniority: z.string().trim().min(1).max(120),
  strengths: z.array(z.string().trim().min(1).max(300)).max(10),
  gaps: z.array(z.string().trim().min(1).max(300)).max(10),
  questions: z.array(z.string().trim().min(1).max(300)).max(10),
  explanation: z.string().trim().min(1).max(1800),
});

/** Explicitly requested vacancy assessment. Sends no names, contacts, address, photo or private profile fields. */
export async function assessVacancy(
  folder: string,
  profile: CandidateProfile,
  description: string,
): Promise<(VacancyAssessment & { model: string }) | undefined> {
  if (!description.trim() || description.length > 60_000) return;
  const professionalProfile = {
    skills: profile.skills
      .filter((skill) => skill.includeInMatching ?? skill.includeInCv)
      .map((skill) => ({
        name: skill.name,
        level: skill.level ?? null,
        professionalUse: skill.professionalUse,
        tags: skill.tags,
      })),
    projects: profile.projects
      .filter((project) => project.includeInCv && project.visibility === 'public')
      .map((project) => ({
        category: project.category,
        tags: project.tags,
        technologies: project.technologies,
      })),
    experience: profile.experience
      .filter((entry) => entry.includeInCv && entry.visibility === 'public')
      .map((entry) => ({
        category: entry.category,
        tags: entry.tags,
        technologies: entry.technologies,
      })),
    education: profile.education.map((entry) => ({
      degree: entry.degree,
      status: entry.status ?? null,
    })),
    languages: profile.languages.map((entry) => ({
      language: entry.language,
      level: entry.level ?? null,
    })),
  };
  try {
    const json = await callGroq(
      folder,
      {
        max_completion_tokens: 1600,
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You compare a public vacancy description with an early-career candidate profile. ' +
              'Use only supplied facts. Never infer professional corporate experience from personal projects or homelab work. ' +
              'Do not invent qualifications, years, salary, location eligibility or employer facts. ' +
              'Judge seniority and mandatory experience conservatively. Four or more years, senior, lead, principal, head or director roles are incompatible stretch decisions unless the text clearly proves otherwise. ' +
              'Do not treat preferred technologies or 1–3 preferred years as automatic incompatibility. ' +
              'Return strict JSON in European Portuguese with keys verdict, confidence, seniority, strengths, gaps, questions and explanation. ' +
              'verdict must be excellent, good, stretch, incompatible or unknown. ' +
              'confidence must be high, medium or low. strengths/gaps/questions are arrays of short strings.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              candidate: professionalProfile,
              vacancyDescription: description,
            }),
          },
        ],
      },
      2,
      12_000,
    );
    if (!json) return;
    const text = response.parse(json).choices[0]!.message.content;
    const parsed = vacancyAssessmentSchema.parse(JSON.parse(text));
    return { ...parsed, model: GROQ_MODEL };
  } catch {
    return;
  }
}

// Private in-memory cache. The key contains the complete profile hash, so any profile change invalidates it.
const assistedCache = new Map<string, AssistedDraft>();
const CACHE_LIMIT = 32;

export function clearAiCache(): void {
  assistedCache.clear();
}

/**
 * Builds the rewrite whitelist from only the approved facts actually sent to the model:
 * headline, consented summary and consented entries. Entry IDs are deliberately excluded.
 */
function approvedTokens(values: string[]): Set<string> {
  const tokens = new Set<string>();
  const add = (value: string) => {
    const clean = value.trim().toLowerCase();
    if (!clean) return;
    tokens.add(clean);
    for (const raw of clean.match(/[\p{L}\p{N}+#.-]+/gu) ?? []) {
      const token = raw.replace(/^[.-]+|[.-]+$/g, '');
      if (token) tokens.add(token);
    }
  };
  for (const value of values) add(value);
  // Approve multi-word labels (Active Directory, C++, .NET, ...) only when the exact phrase appears.
  for (const code of TECHNOLOGIES) {
    const label = techLabel(code).toLowerCase();
    for (const candidate of new Set([label, code.toLowerCase(), code.toLowerCase().replaceAll('_', ' ')])) {
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
      if (values.some((value) => pattern.test(value))) {
        tokens.add(label);
        tokens.add(code.toLowerCase());
      }
    }
  }
  return tokens;
}

// Common resume sentence starters that are not proper nouns or new facts.
const SENTENCE_STARTERS = new Set(
  (
    'a an the this that these those it its i my me our we you your they their he she his her ' +
    'in on at for from by to of and or but nor so yet as with without within during through across ' +
    'while when where after before since until although though because if unless also additionally furthermore moreover ' +
    'however therefore meanwhile currently recently now then there here both each every all some many most few several ' +
    'such other another more less than instead rather overall together along around about above under over between among ' +
    'using used uses use utilize utilizes leveraging via per plus including included includes ' +
    'seeking looking aiming targeting pursuing interested passionate dedicated committed focused ' +
    'experienced skilled proficient knowledgeable familiar comfortable able capable ready open eager enthusiastic fluent ' +
    'native advanced intermediate basic elementary ' +
    'strong solid good excellent practical hands-on detail-oriented detail results-driven proactive analytical ' +
    'organized organised methodical reliable collaborative self-motivated self-taught curious quick fast based located ' +
    'junior senior entry-level mid-level recent current professional candidate student graduate educated trained certified ' +
    'computer engineering information technology science software systems network linux backend frontend full-stack ' +
    'bachelor bsc msc degree master diploma ' +
    'build builds building built develop develops developing developed design designs designing designed ' +
    'create creates creating created implement implements implementing implemented configure configures configuring configured ' +
    'install installs installing installed maintain maintains maintaining maintained manage manages managing managed ' +
    'administer administers administering administered support supports supporting supported assist assists assisting assisted ' +
    'help helps helping helped collaborate collaborates collaborating collaborated contribute contributes contributing contributed ' +
    'work works working worked study studies studying studied learn learns learning learned research researches researching researched ' +
    'investigate investigates investigating investigated troubleshoot troubleshoots troubleshooting troubleshot ' +
    'debug debugs debugging debugged test tests testing tested monitor monitors monitoring monitored automate automates automating automated ' +
    'document documents documenting documented deploy deploys deploying deployed run runs running ran host hosts hosting hosted ' +
    'provide provides providing provided ensure ensures ensuring ensured resolve resolves resolving resolved ' +
    'participate participates participating participated complete completes completing completed prepare prepares preparing prepared ' +
    'write writes writing wrote set sets setting operate operates operating operated ' +
    'protect protects protecting protected secure secures securing secured backup backups ' +
    'perform performs performing performed handle handles handling handled follow follows following followed ' +
    'keep keeps keeping kept track tracks tracking tracked report reports reporting reported'
  ).split(/\s+/),
);

/** Rejects HTML, URLs other than approved links, invented numbers or technologies outside the approved facts. */
export function isGroundedRewrite(
  text: string,
  _profile: CandidateProfile,
  allowedTokens: Set<string>,
): boolean {
  if (/[\u0000-\u001f\u007f]/.test(text)) return false;
  if (/<[^>]*>/.test(text) || /<\/?[a-z]/i.test(text)) return false;
  if (/(?:https?:\/\/|www\.|@)/i.test(text)) return false;
  const allowedTech = new Set<string>();
  for (const code of TECHNOLOGIES) {
    const lowerCode = code.toLowerCase();
    const lowerLabel = techLabel(code).toLowerCase();
    if (
      allowedTokens.has(lowerCode) ||
      allowedTokens.has(lowerCode.replaceAll('_', ' ')) ||
      allowedTokens.has(lowerLabel)
    ) {
      allowedTech.add(lowerCode);
    }
  }
  for (const code of TECHNOLOGIES) {
    const label = techLabel(code);
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (pattern.test(text) && !allowedTech.has(code.toLowerCase())) return false;
  }
  // Any number, year or metric must already exist in the approved facts sent to the model.
  for (const token of text.match(/[\p{L}\p{N}]*\d[\p{L}\p{N}]*/gu) ?? []) {
    if (!allowedTokens.has(token.toLowerCase().replace(/^[.-]+|[.-]+$/g, ''))) return false;
  }
  // Capitalised names (companies, schools, certifications) must be evidenced, including sentence starts.
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const words = sentence.match(/[\p{L}][\p{L}\p{N}+#.-]*/gu) ?? [];
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      if (word.length < 2 || !/^\p{Lu}/u.test(word)) continue;
      const normalized = word.toLowerCase().replace(/[.-]+$/g, '');
      if (allowedTokens.has(normalized)) continue;
      if (i === 0 && SENTENCE_STARTERS.has(normalized)) continue;
      return false;
    }
  }
  return true;
}

/**
 * Mode C: explicitly opted-in assisted writing, limited strictly to approved profile facts.
 * The returned content is a draft until the user reviews and approves it.
 */
export async function assistedDraft(
  folder: string,
  profile: CandidateProfile,
  details: Pick<Details, 'role' | 'skills'>,
  base: CvContent,
): Promise<AssistedDraft | undefined> {
  if (!base.summary && !base.entries.length) return undefined;
  const summaryConsent = profile.summaries.some((s) => s.text === base.summary && s.aiTextConsent);
  const eligibleEntries = base.entries.filter((entry) =>
    entry.source === 'project'
      ? profile.projects.find((project) => project.id === entry.id)?.aiTextConsent === true
      : profile.experience.find((experience) => experience.id === entry.id)?.aiTextConsent === true,
  );
  if (!summaryConsent && !eligibleEntries.length) return;
  try {
    const approvedSummary = summaryConsent ? base.summary : undefined;
    // Job role/skills give context only; they are never part of the candidate whitelist.
    const approvedInput = {
      role: details.role,
      skills: details.skills,
      headline: base.headline,
      ...(approvedSummary ? { summary: approvedSummary } : {}),
      entries: eligibleEntries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        category: entry.category,
        period: entry.period ?? '',
        stack: entry.stack,
        bullets: entry.bullets,
      })),
    };
    const cacheKey = createHash('sha256')
      .update(JSON.stringify({ profile, details, base }))
      .digest('hex');
    const cached = assistedCache.get(cacheKey);
    if (cached) return cached;
    const json = await callGroq(
      folder,
      {
        max_completion_tokens: 2048,
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are editing a candidate CV draft. Use ONLY facts in the supplied approved profile data. ' +
              'Never invent employers, dates, years, metrics, technologies, education, certifications or language levels. ' +
              'Return strict JSON: {"summary": string (only when a summary is supplied), "entries": [{"id": existing supplied entry id, "bullets": [string]}]}. ' +
              'Only rewrite wording of the supplied summary and existing bullets; keep the same facts. No HTML, URLs, markdown or extra fields. ' +
              'Keep lines concise and professional in English.',
          },
          { role: 'user', content: JSON.stringify(approvedInput) },
        ],
      },
      2,
      12_000,
    );
    if (!json) return;
    const text = response.parse(json).choices[0]!.message.content;
    const draft = assistedResponseSchema.parse(JSON.parse(text));
    if (!draft.summary && !draft.entries.length) return;
    if (draft.summary !== undefined && !summaryConsent) return;
    if (draft.entries.length > eligibleEntries.length) return;
    const eligibleIds = new Map(eligibleEntries.map((entry) => [entry.id, entry]));
    if (new Set(draft.entries.map((e) => e.id)).size !== draft.entries.length) return;
    const allowedTokens = approvedTokens([
      base.headline,
      ...(approvedSummary ? [approvedSummary] : []),
      ...eligibleEntries.flatMap((entry) => [
        entry.title,
        entry.category,
        entry.period ?? '',
        entry.stack,
        ...entry.bullets,
      ]),
    ]);
    if (draft.summary !== undefined && !isGroundedRewrite(draft.summary, profile, allowedTokens)) return;
    const rewritten = new Map<string, string[]>();
    for (const item of draft.entries) {
      const original = eligibleIds.get(item.id);
      if (!original) return;
      if (item.bullets.length > original.bullets.length) return;
      if (!item.bullets.every((bullet) => isGroundedRewrite(bullet, profile, allowedTokens))) return;
      rewritten.set(item.id, item.bullets);
    }
    const content: CvContent = {
      ...structuredClone(base),
      summary: draft.summary ?? base.summary,
      entries: base.entries.map((entry) =>
        rewritten.has(entry.id) ? { ...entry, bullets: rewritten.get(entry.id)! } : entry,
      ),
    };
    const result = { content, model: GROQ_MODEL };
    if (assistedCache.size >= CACHE_LIMIT) {
      const oldest = assistedCache.keys().next().value;
      if (oldest) assistedCache.delete(oldest);
    }
    assistedCache.set(cacheKey, result);
    return result;
  } catch {
    // Any invalid, hallucinated, rate-limited or unavailable response falls back to local content.
    return;
  }
}
