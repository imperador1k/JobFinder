import { z } from 'zod';
import { ROLES, TECHNOLOGIES } from './taxonomy.ts';
import { profileSchema as legacyProfileSchema, type Profile as LegacyProfile } from './profile.ts';

/** The approved, structured candidate profile (version 2). It is the single source of truth for CVs. */
export const PROFILE_VERSION = 2 as const;

const id = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_-]{1,63}$/, 'Identificador inválido.');
const line = z.string().trim().min(1).max(300);
const longLine = z.string().trim().min(1).max(900);
const optionalShort = z.string().trim().min(1).max(120).optional();
const tagList = z
  .array(z.union([z.enum(ROLES), z.enum(TECHNOLOGIES)]))
  .max(40)
  .refine((items) => new Set(items).size === items.length, 'Etiquetas repetidas.');
const dateText = z
  .string()
  .trim()
  .regex(/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/, 'Usa o formato AAAA ou AAAA-MM.');
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa o formato AAAA-MM-DD.')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    );
  }, 'Data inválida.');
const target = z
  .string()
  .trim()
  .regex(/^[A-Za-z-]+:[a-z0-9]+$/, 'Referência de vaga inválida.')
  .optional();
const httpsUrl = z
  .string()
  .trim()
  .max(400)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Usa um endereço HTTPS completo.');
const handle = z
  .string()
  .trim()
  .regex(/^[\w-]{1,100}$/, 'Indica apenas o identificador, sem endereço nem barras.');
const bullet = z.strictObject({ id, text: longLine });

export const SKILL_LEVELS = ['EXPOSURE', 'WORKING', 'PROFICIENT', 'ADVANCED'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const ENTRY_CATEGORIES = [
  'professional_employment',
  'internship',
  'freelance',
  'personal_project',
  'academic_project',
  'homelab',
  'open_source',
] as const;
export type EntryCategory = (typeof ENTRY_CATEGORIES)[number];

export const PROJECT_CATEGORIES = [
  'personal_project',
  'academic_project',
  'homelab',
  'freelance',
  'open_source',
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const ENTRY_CATEGORY_LABELS: Record<EntryCategory, string> = {
  professional_employment: 'Professional experience',
  internship: 'Internship',
  freelance: 'Freelance',
  personal_project: 'Personal project',
  academic_project: 'Academic project',
  homelab: 'Homelab',
  open_source: 'Open source contribution',
};

export const PROJECT_CATEGORY_LABELS: Record<ProjectCategory, string> = {
  personal_project: 'Personal project',
  academic_project: 'Academic project',
  homelab: 'Homelab',
  freelance: 'Client projects',
  open_source: 'Personal project, open source',
};

export const AVAILABILITY_KINDS = ['available', 'limited', 'unavailable'] as const;
export type AvailabilityKind = (typeof AVAILABILITY_KINDS)[number];

export const AVAILABILITY_KIND_LABELS: Record<AvailabilityKind, string> = {
  available: 'Disponível',
  limited: 'Disponibilidade limitada',
  unavailable: 'Indisponível',
};

export const availabilityRangeSchema = z
  .strictObject({
    id,
    start: isoDate,
    end: isoDate,
    kind: z.enum(AVAILABILITY_KINDS),
    note: optionalShort,
  })
  .refine((range) => range.start <= range.end, {
    path: ['end'],
    message: 'A data de fim tem de ser igual ou posterior ao início.',
  });
export type AvailabilityRange = z.infer<typeof availabilityRangeSchema>;

export const personalSchema = z.strictObject({
  fullName: z.string().trim().min(1, 'Indica o nome completo.').max(120),
  displayName: optionalShort,
  email: z.email('Indica um email válido.').max(200),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9() .-]{6,30}$/, 'Telefone inválido.')
    .optional(),
  location: z.string().trim().min(1, 'Indica a localização.').max(120),
  linkedin: handle.optional(),
  github: handle.optional(),
  portfolio: httpsUrl.optional(),
  availability: optionalShort,
  availabilityRanges: z.array(availabilityRangeSchema).max(24).optional(),
  graduationDate: dateText.optional(),
});

export const headlineSchema = z.strictObject({
  id,
  title: z.string().trim().min(1, 'Escreve o título profissional.').max(160),
  tags: tagList,
  target,
});

export const summarySchema = z.strictObject({
  id,
  text: longLine,
  tags: tagList,
  target,
  aiTextConsent: z.boolean(),
});

export const skillSchema = z.strictObject({
  id,
  name: z.string().trim().min(1, 'Indica o nome da competência.').max(80),
  category: z.string().trim().min(1, 'Indica a categoria.').max(60),
  level: z.enum(SKILL_LEVELS).optional(),
  context: z.string().trim().min(1).max(300).optional(),
  projectIds: z
    .array(id)
    .max(40)
    .refine((items) => new Set(items).size === items.length, 'Projetos repetidos.'),
  professionalUse: z.boolean(),
  evidence: z.string().trim().min(1).max(300).optional(),
  includeInCv: z.boolean(),
  includeInMatching: z.boolean().optional(),
  tags: tagList,
});

export const projectSchema = z.strictObject({
  id,
  name: z.string().trim().min(1, 'Indica o nome do projeto.').max(120),
  category: z.enum(PROJECT_CATEGORIES),
  summary: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().min(1).max(1500).optional(),
  technologies: z.array(line).max(20),
  bullets: z.array(bullet).max(6),
  features: z.array(line).max(12),
  problemsSolved: z.array(line).max(8),
  decisions: z.array(line).max(8),
  results: z.array(line).max(8),
  repo: httpsUrl.optional(),
  status: optionalShort,
  visibility: z.enum(['public', 'private']),
  includeInCv: z.boolean(),
  aiTextConsent: z.boolean(),
  evidence: z.string().trim().max(500).optional(),
  tags: tagList,
});

export const experienceSchema = z.strictObject({
  id,
  category: z.enum(ENTRY_CATEGORIES),
  title: z.string().trim().min(1, 'Indica o título.').max(160),
  organization: optionalShort,
  start: dateText.optional(),
  end: dateText.optional(),
  current: z.boolean(),
  description: z.string().trim().min(1).max(1500).optional(),
  responsibilities: z.array(line).max(10),
  outcomes: z.array(line).max(8),
  skills: z.array(line).max(20),
  technologies: z.array(line).max(20),
  links: z.array(httpsUrl).max(4),
  bullets: z.array(bullet).max(6),
  visibility: z.enum(['public', 'private']),
  includeInCv: z.boolean(),
  aiTextConsent: z.boolean(),
  evidence: z.string().trim().max(500).optional(),
  tags: tagList,
});

export const educationSchema = z.strictObject({
  id,
  degree: z.string().trim().min(1, 'Indica o curso ou grau.').max(160),
  institution: optionalShort,
  start: dateText.optional(),
  end: dateText.optional(),
  status: z.enum(['in_progress', 'completed', 'expected']).optional(),
  modules: z.array(line).max(12),
  notes: z.string().trim().min(1).max(400).optional(),
});

export const languageSchema = z.strictObject({
  id,
  language: z.string().trim().min(1, 'Indica o idioma.').max(80),
  level: optionalShort,
  certification: optionalShort,
  selfAssessment: z.boolean(),
  notes: z.string().trim().min(1).max(300).optional(),
});

const uniqueIds = (items: { id: string }[]) => new Set(items.map((item) => item.id)).size === items.length;
const uniqueBullets = (items: { bullets: { id: string }[] }[]) =>
  items.every((entry) => new Set(entry.bullets.map((b) => b.id)).size === entry.bullets.length);

export const candidateProfileSchema = z
  .strictObject({
    version: z.literal(PROFILE_VERSION),
    personal: personalSchema,
    headlines: z.array(headlineSchema).max(20),
    summaries: z.array(summarySchema).max(20),
    skills: z.array(skillSchema).max(80),
    projects: z.array(projectSchema).max(40),
    experience: z.array(experienceSchema).max(40),
    education: z.array(educationSchema).max(10),
    languages: z.array(languageSchema).max(12),
  })
  .superRefine((profile, context) => {
    const ranges = profile.personal.availabilityRanges ?? [];
    const all = [
      ...profile.headlines,
      ...profile.summaries,
      ...profile.skills,
      ...profile.projects,
      ...profile.experience,
      ...profile.education,
      ...profile.languages,
      ...ranges,
    ];
    if (!uniqueIds(all)) {
      context.addIssue({ code: 'custom', path: [], message: 'Identificadores duplicados no perfil.' });
    }
    const ordered = ranges.slice().sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    for (let index = 1; index < ordered.length; index++) {
      if (ordered[index]!.start <= ordered[index - 1]!.end) {
        context.addIssue({
          code: 'custom',
          path: ['personal', 'availabilityRanges'],
          message: 'Os intervalos de disponibilidade não se podem sobrepor.',
        });
        break;
      }
    }
    const projectIds = new Set(profile.projects.map((project) => project.id));
    for (const [index, skill] of profile.skills.entries()) {
      if (skill.projectIds.some((projectId) => !projectIds.has(projectId))) {
        context.addIssue({
          code: 'custom',
          path: ['skills', index, 'projectIds'],
          message: 'Projeto associado inexistente.',
        });
      }
    }
    if (!uniqueBullets([...profile.projects, ...profile.experience])) {
      context.addIssue({ code: 'custom', path: [], message: 'Bullet points duplicados.' });
    }
  });

export type CandidateProfile = z.infer<typeof candidateProfileSchema>;
export type Personal = z.infer<typeof personalSchema>;
export type Headline = z.infer<typeof headlineSchema>;
export type Summary = z.infer<typeof summarySchema>;
export type Skill = z.infer<typeof skillSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Experience = z.infer<typeof experienceSchema>;
export type Education = z.infer<typeof educationSchema>;
export type CandidateLanguage = z.infer<typeof languageSchema>;

/** Returns the availability range covering an ISO calendar date (inclusive), if any. */
export function availabilityForDate(
  ranges: readonly AvailabilityRange[] | undefined,
  date: string,
): AvailabilityRange | undefined {
  return (ranges ?? []).find((range) => range.start <= date && date <= range.end);
}

export type CandidateMatchingEvidence = {
  skills: string[];
  professionalSkills: string[];
  projectSkills: string[];
  education: string[];
  languages: string[];
};

/** Derives matching evidence from the approved profile without inferring professional experience. */
export function deriveCandidateMatchingEvidence(profile: CandidateProfile): CandidateMatchingEvidence {
  const unique = <T>(items: T[]) => [...new Set(items)];
  const matchingSkills = profile.skills.filter((skill) => skill.includeInMatching ?? skill.includeInCv);
  const skills = unique(matchingSkills.flatMap((skill) => [...skill.tags]));
  const professionalSkills = unique(
    matchingSkills.filter((skill) => skill.professionalUse).flatMap((skill) => [...skill.tags]),
  );
  const projectSkills = unique(
    [
      ...profile.projects.filter((project) => project.includeInCv && project.visibility === 'public'),
      ...profile.experience.filter((entry) => entry.includeInCv && entry.visibility === 'public'),
    ].flatMap((entry) => [...entry.tags]),
  );
  return {
    skills,
    professionalSkills,
    projectSkills,
    education: profile.education.map((entry) => entry.degree),
    languages: profile.languages.map((entry) => entry.language),
  };
}

export function emptyProfile(): CandidateProfile {
  return {
    version: PROFILE_VERSION,
    personal: { fullName: '', email: '', location: '' },
    headlines: [],
    summaries: [],
    skills: [],
    projects: [],
    experience: [],
    education: [],
    languages: [],
  };
}

export function createId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  return `${prefix.toLowerCase().replace(/[^a-z]/g, '').slice(0, 8) || 'item'}-${random}`;
}

/**
 * Accepts handles as people type them, including full profile URLs. Never fetches anything.
 * A URL for a different site returns undefined rather than guessing a handle.
 */
export function normalizeHandle(raw: string | undefined, kind: 'github' | 'linkedin'): string | undefined {
  const value = raw?.trim() ?? '';
  if (!value) return undefined;
  if (/^@?[\w-]{1,100}$/.test(value)) return value.replace(/^@/, '');
  try {
    const hasScheme = /^https?:\/\//i.test(value);
    const url = new URL(hasScheme ? value : `https://${value}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (kind === 'github' && host === 'github.com') return parts[0]?.replace(/^@/, '') || undefined;
    if (kind === 'linkedin' && host === 'linkedin.com') {
      return (parts[0] === 'in' ? parts[1] : parts[0])?.replace(/^@/, '') || undefined;
    }
    return undefined;
  } catch {
    return value.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
  }
}

const isLegacyShape = (raw: unknown): raw is LegacyProfile =>
  typeof raw === 'object' && raw !== null && !('version' in raw) && 'headlines' in raw && 'name' in raw;

/** Reads either a version 2 profile or a legacy profile. */
export function parseProfile(raw: unknown): CandidateProfile {
  if (isLegacyShape(raw)) return legacyToCandidate(legacyProfileSchema.parse(raw));
  return candidateProfileSchema.parse(raw);
}

export function legacyToCandidate(p: LegacyProfile): CandidateProfile {
  const headlines: Headline[] = p.headlines.map((h, i) => ({
    id: `headline-legacy-${i + 1}`,
    title: h.title,
    tags: h.tags,
    ...(h.target ? { target: h.target } : {}),
  }));
  const summaries: Summary[] = p.headlines.map((h, i) => ({
    id: `summary-legacy-${i + 1}`,
    text: h.summary,
    tags: h.tags,
    ...(h.target ? { target: h.target } : {}),
    aiTextConsent: false,
  }));
  const skills: Skill[] = p.skills.flatMap((group, gi) =>
    group.text
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name, si) => ({
        id: `skill-legacy-${gi + 1}-${si + 1}`,
        name,
        category: group.group,
        tags: group.tags,
        projectIds: [],
        professionalUse: false,
        includeInCv: true,
      })),
  );
  const projects: Project[] = p.projects.map((project, i) => ({
    id: `project-legacy-${i + 1}`,
    name: project.name,
    category: 'personal_project' as const,
    technologies: project.stack
      .split(/\s*[·,]\s*/)
      .map((item) => item.trim())
      .filter(Boolean),
    bullets: project.bullets.map((text, bi) => ({ id: `project-legacy-${i + 1}-bullet-${bi + 1}`, text })),
    features: [],
    problemsSolved: [],
    decisions: [],
    results: [],
    visibility: 'public' as const,
    includeInCv: true,
    aiTextConsent: false,
    tags: project.tags,
  }));
  const experience: Experience[] = p.freelance
    ? [
        {
          id: 'experience-legacy-1',
          category: 'freelance' as const,
          title: 'Freelance Web Development',
          current: false,
          responsibilities: [],
          outcomes: [],
          skills: [],
          technologies: [],
          links: [],
          bullets: [{ id: 'experience-legacy-1-bullet-1', text: p.freelance }],
          visibility: 'public' as const,
          includeInCv: true,
          aiTextConsent: false,
          tags: [],
        },
      ]
    : [];
  const education: Education[] = p.education
    ? [{ id: 'education-legacy-1', degree: p.education, modules: [] }]
    : [];
  const languages: CandidateLanguage[] = p.languages
    ? [{ id: 'language-legacy-1', language: p.languages, selfAssessment: false }]
    : [];
  return candidateProfileSchema.parse({
    version: PROFILE_VERSION,
    personal: {
      fullName: p.name,
      email: p.email,
      location: p.location,
      ...(p.github ? { github: p.github } : {}),
      ...(p.linkedin ? { linkedin: p.linkedin } : {}),
    },
    headlines,
    summaries,
    skills,
    projects,
    experience,
    education,
    languages,
  });
}
