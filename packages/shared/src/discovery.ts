import { z } from 'zod';
import { LOCATIONS, ROLES, TECHNOLOGIES, SENIORITIES, WORK_MODELS, CONTRACTS } from './taxonomy.ts';

export const boards = [
  'BoschGroup',
  'Devoteam',
  'NatixisInPortugal',
  'AlterSolutions',
  'Devexperts',
  'Eurofins',
] as const;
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
};

export const referenceSchema = z
  .strictObject({
    source: z.enum(sources),
    id: z.string().regex(/^[1-9]\d{0,17}$|^[a-f0-9]{16}$/),
  })
  .refine((r) => (r.source === 'Indeed' ? r.id.length === 16 : /^[1-9]\d{0,17}$/.test(r.id)));
export type Reference = z.infer<typeof referenceSchema>;
export function link({ source, id }: Reference) {
  switch (source) {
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
  finalYear: z.enum(answers),
});
export type Details = z.infer<typeof detailsSchema>;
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
  finalYear: 'unknown',
};
export type Match = {
  score: number | null;
  coverage: number;
  status: 'excluded' | 'incomplete' | 'review_required' | 'recommended' | 'good_match' | 'not_recommended';
  reasons: string[];
  questions: string[];
  exclusions: string[];
};
export type Opportunity = Reference & {
  details: Details;
  state: State;
  match: Match;
  added: number;
  published: number | null;
};
export type Report = { added: number; failed: string[]; at: number };
export type Inbox = { preferences: Preferences; items: Opportunity[]; report: Report | null };
