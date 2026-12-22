import { z } from 'zod';
import {
  REQUIREMENTS,
  WORK_REQUIREMENTS,
  WORK_MODELS_IN_TEXT,
  LOCATIONS,
  ROLES,
  TECHNOLOGIES,
  SENIORITIES,
  WORK_MODELS,
  CONTRACTS,
  EXPERIENCE_AREAS,
  EXPERIENCE_REQUIREMENT_LEVELS,
} from './taxonomy.ts';

export const smartBoards = [
  'BoschGroup',
  'Devoteam',
  'NatixisInPortugal',
  'AlterSolutions',
  'Devexperts',
  'Eurofins',
] as const;
export const greenhouse = ['Cloudflare', 'Feedzai', 'Datadog', 'PagerDuty', 'Talkdesk'] as const;
export const ashby = ['EverAI', 'Zego', 'Ashby'] as const;
export const boards = [...smartBoards, ...greenhouse, ...ashby, 'Jobicy', 'Remotive'] as const;
export const sources = ['LinkedIn', 'Net-Empregos', 'Indeed', ...boards] as const;
export const states = ['new', 'saved', 'applied', 'ignored'] as const;
export type State = (typeof states)[number];

const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .max(100)
    .refine((a) => new Set(a).size === a.length);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const preferencesSchema = z
  .strictObject({
    roles: unique(z.enum(ROLES)).refine((a) => a.length > 0),
    skills: unique(z.enum(TECHNOLOGIES)),
    districts: unique(z.enum(LOCATIONS)),
    models: unique(z.enum(WORK_MODELS).exclude(['unknown'])).refine((a) => a.length > 0),
    years: z.int().min(0).max(30),
    classStart: time,
    practicalStart: time,
    commute: z.int().min(0).max(240),
    daily: z.boolean(),
    dailyTime: time.optional(),
    manualSearchSatisfiesDaily: z.boolean().default(false),
  })
  .refine((p) => p.classStart <= p.practicalStart);
export type Preferences = z.infer<typeof preferencesSchema>;
export const defaults: Preferences = {
  roles: [
    'LINUX_ADMINISTRATION',
    'SYSTEMS_ADMINISTRATION',
    'INFRASTRUCTURE',
    'IT_OPERATIONS',
    'TECHNICAL_SUPPORT',
    'APPLICATION_SUPPORT',
    'DEVOPS',
    'CLOUD_ENGINEERING',
    'BACKEND_DEVELOPMENT',
    'SOFTWARE_DEVELOPMENT',
    'NETWORK_ENGINEERING',
  ],
  skills: ['LINUX', 'DOCKER', 'GIT', 'JAVASCRIPT', 'TYPESCRIPT', 'NODEJS', 'POSTGRESQL', 'REACT'],
  districts: ['LISBOA', 'SANTAREM', 'COIMBRA'],
  models: ['remote', 'hybrid', 'on_site'],
  years: 0,
  classStart: '16:30',
  practicalStart: '19:00',
  commute: 0,
  daily: false,
  dailyTime: '07:00',
  manualSearchSatisfiesDaily: false,
};

export const referenceSchema = z
  .strictObject({
    source: z.enum(sources),
    id: z.string().regex(/^[1-9]\d{0,17}$|^[a-f0-9]{16}$|^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
  })
  .refine((r) =>
    r.source === 'Indeed'
      ? r.id.length === 16
      : ashby.some((board) => board === r.source)
        ? /^[0-9a-f-]{36}$/i.test(r.id)
        : /^[1-9]\d{0,17}$/.test(r.id),
  );
export type Reference = z.infer<typeof referenceSchema>;
export function validJobicyUrl(id: string, url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.length <= 300 &&
    /^https:\/\/jobicy\.com\/jobs\/[1-9]\d{0,17}-[a-z0-9-]+$/.test(url) &&
    url.startsWith('https://jobicy.com/jobs/' + id + '-')
  );
}
export function validRemotiveUrl(id: string, url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 500) return false;
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    parsed.protocol === 'https:' &&
    parsed.hostname === 'remotive.com' &&
    !parsed.username &&
    !parsed.password &&
    !parsed.port &&
    !parsed.search &&
    !parsed.hash &&
    new RegExp('^/remote-jobs/(?:[a-z0-9-]+/)?[a-z0-9-]+-' + id + '/?$').test(parsed.pathname)
  );
}
export type VacancyLink = Reference & { jobicyUrl?: string; applicationUrl?: string };
export function link(ref: VacancyLink) {
  const base = canonical(ref);
  const url = ref.applicationUrl;
  if (ref.source === 'Remotive' && url && validRemotiveUrl(ref.id, url)) return url;
  if (!url || url === base) return base;
  if (url.length <= 500 && url.startsWith(base)) {
    const tail = url.slice(base.length);
    if (ref.source === 'Net-Empregos' && /^[a-z0-9-]+\/?$/i.test(tail)) return url;
    if (smartBoards.some((s) => s === ref.source) && /^-[a-z0-9-]+\/?$/i.test(tail)) return url;
  }
  return base;
}
function canonical({ source, id, jobicyUrl }: VacancyLink) {
  switch (source) {
    case 'Jobicy':
      if (!validJobicyUrl(id, jobicyUrl)) throw new Error('Invalid Jobicy reference');
      return jobicyUrl;
    case 'Remotive':
      return 'https://remotive.com/remote-jobs?search=' + encodeURIComponent(id);
    case 'Cloudflare':
      return 'https://boards.greenhouse.io/cloudflare/jobs/' + id + '?gh_jid=' + id;
    case 'Feedzai':
      return 'https://careers.feedzai.com/job_description?gh_jid=' + id;
    case 'Datadog':
      return 'https://careers.datadoghq.com/detail/' + id + '/?gh_jid=' + id;
    case 'PagerDuty':
      return 'https://job-boards.greenhouse.io/pagerduty/jobs/' + id;
    case 'Talkdesk':
      return 'https://job-boards.greenhouse.io/talkdesk2/jobs/' + id + '?gh_jid=' + id;
    case 'EverAI':
      return 'https://jobs.ashbyhq.com/everai/' + id;
    case 'Zego':
      return 'https://jobs.ashbyhq.com/zego/' + id;
    case 'Ashby':
      return 'https://jobs.ashbyhq.com/ashby/' + id;
    case 'LinkedIn':
      return 'https://www.linkedin.com/jobs/view/' + id + '/';
    case 'Net-Empregos':
      return 'https://www.net-empregos.com/' + id + '/';
    case 'Indeed':
      return 'https://pt.indeed.com/viewjob?jk=' + id;
    default:
      return 'https://jobs.smartrecruiters.com/' + source + '/' + id;
  }
}
export const workloads = ['unknown', 'full_time', 'part_time'] as const;
export const hours = ['unknown', 'fixed', 'rotating', 'night', 'regular_on_call'] as const;
export const periods = ['unknown', 'classes', 'exams_only', 'both'] as const;
export const answers = ['unknown', 'yes', 'no'] as const;
export const detailsSchema = z.strictObject({
  role: z.enum(ROLES).nullable(),
  seniority: z.enum(SENIORITIES),
  skills: unique(z.enum(TECHNOLOGIES)),
  district: z.enum(LOCATIONS).nullable(),
  model: z.enum(WORK_MODELS),
  portugal: z.enum(answers),
  contract: z.enum(CONTRACTS).nullable(),
  paid: z.enum(answers),
  minimumConfirmed: z.enum(answers),
  workload: z.enum(workloads).default('unknown'),
  hours: z.enum(hours),
  end: time.nullable(),
  period: z.enum(periods),
  yearsRequired: z.int().min(0).max(30).nullable(),
  experienceRequirements: z
    .array(
      z.strictObject({
        area: z.enum(EXPERIENCE_AREAS),
        min: z.int().min(0).max(30),
        max: z.int().min(0).max(30).nullable(),
        requirement: z.enum(EXPERIENCE_REQUIREMENT_LEVELS),
      }).refine(({ min, max }) => max === null || max >= min),
    )
    .max(20)
    .default([]),
  finalYear: z.enum(answers),
});
export type Details = z.infer<typeof detailsSchema>;

/**
 * Mandatory professional experience taken only from REQUIRED requirements
 * (or the legacy single value when there are no structured requirements).
 * Preferred, optional and unclassified entries never become mandatory.
 */
export type RequiredExperience =
  | { kind: 'known'; min: number; unknown: boolean }
  | { kind: 'none' }
  | { kind: 'unknown' };

export function requiredExperience(
  details: Pick<Details, 'experienceRequirements' | 'yearsRequired'>,
): RequiredExperience {
  const entries = details.experienceRequirements;
  if (entries.length > 0) {
    const required = entries.filter(({ requirement }) => requirement === 'REQUIRED');
    if (required.length > 0)
      return {
        kind: 'known',
        min: Math.max(...required.map(({ min }) => min)),
        unknown: entries.some(({ requirement }) => requirement === 'UNKNOWN'),
      };
    if (entries.some(({ requirement }) => requirement === 'UNKNOWN')) return { kind: 'unknown' };
    return { kind: 'none' };
  }
  return details.yearsRequired === null
    ? { kind: 'unknown' }
    : { kind: 'known', min: details.yearsRequired, unknown: false };
}

export const emptyDetails: Details = {
  role: null,
  seniority: 'UNKNOWN',
  skills: [],
  district: null,
  model: 'unknown',
  portugal: 'unknown',
  contract: null,
  paid: 'unknown',
  minimumConfirmed: 'unknown',
  workload: 'unknown',
  hours: 'unknown',
  end: null,
  period: 'unknown',
  yearsRequired: null,
  experienceRequirements: [],
  finalYear: 'unknown',
};
export type Match = {
  score: number | null;
  coverage: number;
  technicalRelevance: number | null;
  technicalCoverage: number;
  eligibility: 'eligible' | 'stretch' | 'excluded' | 'unknown';
  status:
    | 'excluded'
    | 'incomplete'
    | 'review_required'
    | 'recommended'
    | 'good_match'
    | 'stretch'
    | 'not_recommended';
  reasons: string[];
  questions: string[];
  exclusions: string[];
};
export type FeedbackSignal = {
  /** Bounded similarity signal (-100..100); ordering and explanation only. */
  score: number;
  reason: string;
};
export type FeedbackSummary = {
  positive: number;
  negative: number;
  active: boolean;
};
export type CvVersion = {
  id: number;
  created: number;
  photo: boolean;
  status: 'draft' | 'approved';
  method: 'local' | 'groq_selection' | 'groq_assisted';
  model?: string | null;
  templateVersion: number;
};
export type Opportunity = Reference & {
  applicationUrl?: string;
  versions?: CvVersion[];
  jobicyUrl?: string;
  details: Details;
  state: State;
  match: Match;
  /** Present only on undecided new items when own decisions provide an ordering hint. */
  feedback?: FeedbackSignal;
  added: number;
  published: number | null;
  verifiedAt?: number | null;
  closedAt?: number | null;
  analysis?: {
    status: 'pending' | 'processing' | 'analysed' | 'partial' | 'failed' | 'unavailable' | 'retry_scheduled' | 'manual_review';
    lastAttemptAt: number | null;
    lastSuccessAt: number | null;
    attemptCount: number;
    nextRetryAt: number | null;
    extractorVersion: number;
    failureReason: string | null;
    coverage: number | null;
    manualInformationSupplied: boolean;
    stale: boolean;
  };
};
export type Report = {
  added: number;
  failed: string[];
  at: number;
  attempted?: number;
  successful?: number;
  duplicate?: number;
  durationMs?: number;
  received?: number;
  existing?: number;
  sourcesAttempted?: string[];
  sourcesSuccessful?: string[];
};
export type AnalysisSummary = {
  pending: number;
  processing: number;
  analysed: number;
  partial: number;
  failed: number;
  unavailable: number;
  retryScheduled: number;
  manualReview: number;
};
export type ReviewSummary = {
  activeNew: number;
  newToday: number;
  recommended: number;
  goodMatch: number;
  confirmed: number;
  promising: number;
  reviewRequired: number;
  incomplete: number;
  staleAnalyses: number;
  queue: {
    pending: number;
    processing: number;
    retryScheduled: number;
    total: number;
  };
  failedAnalyses: number;
  unavailableAnalyses: number;
  manualReview: number;
};
export type Inbox = {
  preferences: Preferences;
  items: Opportunity[];
  report: Report | null;
  analysis: AnalysisSummary;
  review: ReviewSummary;
  feedback: FeedbackSummary;
  nextDiscoveryAt: number | null;
};

const lisbonDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Uses the Europe/Lisbon calendar day, regardless of the browser or server timezone. */
export function publishedToday(o: Pick<Opportunity, 'published' | 'added'>, now: number): boolean {
  const timestamp = o.published ?? o.added;
  return lisbonDate.format(timestamp) === lisbonDate.format(now);
}

/**
 * A promising vacancy is in a preferred field with relevant technical evidence, but still has
 * unknown eligibility. It is deliberately not treated as a confirmed recommendation.
 */
export function isPromisingForMe(o: Opportunity, preferences: Preferences): boolean {
  return (
    !o.closedAt &&
    o.match.status === 'review_required' &&
    o.match.eligibility === 'unknown' &&
    o.match.exclusions.length === 0 &&
    o.details.role !== null &&
    preferences.roles.includes(o.details.role) &&
    o.match.technicalRelevance !== null &&
    o.match.technicalRelevance >= 60
  );
}

export function canAnalyseWithAi(source: Reference['source']) {
  return [...smartBoards, ...greenhouse].some((board) => board === source);
}
export function canAnalyse(source: Reference['source']) {
  return canAnalyseWithAi(source) || ashby.some((board) => board === source) || source === 'Jobicy';
}
export const hintsSchema = z.strictObject({
  skills: z.array(z.strictObject({ code: z.enum(TECHNOLOGIES), requirement: z.enum(REQUIREMENTS) })),
  experience: z.strictObject({ min: z.int().min(0).max(30), max: z.int().min(0).max(30).nullable() }).nullable(),
  experienceRequirements: z
    .array(
      z.strictObject({
        area: z.enum(EXPERIENCE_AREAS),
        min: z.int().min(0).max(30),
        max: z.int().min(0).max(30).nullable(),
        requirement: z.enum(EXPERIENCE_REQUIREMENT_LEVELS),
      }),
    )
    .default([]),
  conditions: z.array(z.enum(WORK_REQUIREMENTS)),
  models: z.array(z.enum(WORK_MODELS_IN_TEXT)),
});
export type Hints = z.infer<typeof hintsSchema>;
