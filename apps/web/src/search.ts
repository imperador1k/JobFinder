import {
  isPromisingForMe,
  publishedToday,
  requiredExperience,
  type FeedbackSignal,
  type Opportunity,
  type Preferences,
} from '@jobfinder/shared';

export { isPromisingForMe, publishedToday };

const keywords: Record<string, string> = {
  LINUX_ADMINISTRATION: 'Linux',
  SYSTEMS_ADMINISTRATION: 'System Administrator',
  BACKEND_DEVELOPMENT: 'Backend',
  SOFTWARE_DEVELOPMENT: 'Software Engineer',
  TECHNICAL_SUPPORT: 'IT Support',
  APPLICATION_SUPPORT: 'Application Support',
  DEVOPS: 'DevOps',
  NETWORK_ENGINEERING: 'Network Engineer',
  IT_OPERATIONS: 'IT Operations',
  CLOUD_ENGINEERING: 'Cloud Engineer',
  INFRASTRUCTURE: 'Infrastructure',
  DATA_ENGINEERING: 'Data Engineer',
  DATA_ANALYSIS: 'Data Analyst',
  DATABASE_ADMINISTRATION: 'Database Administrator',
  FRONTEND_DEVELOPMENT: 'Frontend',
  FULLSTACK_DEVELOPMENT: 'Full Stack',
  MOBILE_DEVELOPMENT: 'Mobile Developer',
  QUALITY_ASSURANCE: 'QA',
};
const keyword = (code: string) => keywords[code] ?? code.replaceAll('_', ' ').toLowerCase();
export function portals(role: string, preferences: Preferences) {
  const words =
    role === 'preferred'
      ? preferences.roles.map(keyword)
      : role === 'all' || role === 'unknown'
        ? ['IT']
        : [keyword(role)];
  const linked = encodeURIComponent(words.map((w) => (w.includes(' ') ? '"' + w + '"' : w)).join(' OR '));
  const term = encodeURIComponent(words.length === 1 ? words[0]! : 'IT');
  return [
    [
      'LinkedIn',
      'https://www.linkedin.com/jobs/search/?keywords=' + linked + '&location=Portugal&f_E=1%2C2&f_TPR=r604800',
    ],
    ['Net-Empregos', 'https://www.net-empregos.com/pesquisa-empregos.asp?chaves=' + term],
    ['Indeed', 'https://pt.indeed.com/jobs?q=' + term + '&l=Portugal'],
  ] as const;
}

export function matchesRole(role: string, o: Opportunity, p: Preferences) {
  const r = o.details.role;
  if (role === 'all') return true;
  if (role === 'preferred') return !!r && p.roles.includes(r);
  if (role === 'unknown') return !r;
  return role === r;
}
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[_-]/g, ' ');
export function matchesQuery(query: string, o: Opportunity, label: (s: string) => string) {
  const d = o.details;
  const words = normalize(
    [
      o.source,
      o.id,
      d.role ?? '',
      d.role ? keyword(d.role) : '',
      label(d.role ?? 'unknown'),
      label(d.district ?? 'unknown'),
      label(d.model),
      label(d.workload),
      label(d.seniority),
      d.seniority,
      ...d.skills,
    ].join(' '),
  );
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((t) => words.includes(t));
}

export type EvaluationFilter =
  | 'for_me'
  | 'best'
  | 'promising'
  | 'all'
  | 'growth'
  | 'needs_confirmation'
  | 'incomplete'
  | 'excluded'
  | 'pending_analysis'
  | 'recommended'
  | 'good_match'
  | 'not_recommended'
  | 'today'
  | 'pdf'
  | 'closed';

export type ExperienceFilter = 'any' | 'within' | 'above' | 'four_plus' | 'unknown';

/** Evaluation filters always keep closed vacancies out unless the filter asks for them. */
export function matchesEvaluation(filter: EvaluationFilter, o: Opportunity, now: number): boolean {
  const closed = !!o.closedAt;
  if (filter === 'closed') return closed;
  if (filter === 'all') return true;
  if (closed) return false;
  switch (filter) {
    case 'best':
      return o.match.status === 'recommended' || o.match.status === 'good_match';
    case 'growth':
      return o.match.status === 'stretch';
    case 'needs_confirmation':
      return o.match.status === 'review_required' || o.analysis?.status === 'manual_review';
    case 'incomplete':
      return o.match.status === 'incomplete' || o.analysis?.status === 'partial';
    case 'excluded':
      return o.match.status === 'excluded';
    case 'pending_analysis':
      return ['pending', 'processing', 'retry_scheduled'].includes(o.analysis?.status ?? '');
    case 'recommended':
      return o.match.status === 'recommended';
    case 'good_match':
      return o.match.status === 'good_match';
    case 'not_recommended':
      return o.match.status === 'not_recommended';
    case 'today':
      return publishedToday(o, now);
    case 'pdf':
      return !!o.versions?.length;
  }
  return false;
}

/** Preferred, optional and unclassified experience never counts as mandatory. */
export function matchesExperience(filter: ExperienceFilter, o: Opportunity, years: number): boolean {
  const required = requiredExperience(o.details);
  switch (filter) {
    case 'any':
      return true;
    case 'within':
      return (
        required.kind === 'none' ||
        (required.kind === 'known' && !required.unknown && required.min <= years)
      );
    case 'above':
      return required.kind === 'known' && required.min > years;
    case 'four_plus':
      return required.kind === 'known' && required.min >= 4;
    case 'unknown':
      return required.kind === 'unknown' || (required.kind === 'known' && required.unknown);
  }
  return false;
}

export type OpportunityFilters = {
  state: Opportunity['state'];
  evaluation: EvaluationFilter;
  experience: ExperienceFilter;
  role: string;
  query: string;
};

export type MatchGuidance = {
  blockedConfirmation: boolean;
  confirmHeading: string;
  confirmNote: string | null;
  mismatchNote: string | null;
};

/** Human-readable guidance for the card: what blocks confirmation and why a score is not a probability. */
export function matchGuidance(match: Opportunity['match']): MatchGuidance {
  const blockedConfirmation = match.status === 'review_required' || match.status === 'incomplete';
  return {
    blockedConfirmation,
    confirmHeading: blockedConfirmation ? 'Lacunas que impedem confirmação' : 'Pontos a confirmar',
    confirmNote:
      blockedConfirmation && match.questions.length > 0
        ? 'Sem estes dados a vaga não pode ser considerada uma recomendação confirmada.'
        : null,
    mismatchNote:
      match.status === 'not_recommended' && match.score !== null && match.score >= 65
        ? 'A pontuação reflete adequação observada, mas a vaga não é recomendada por estar fora das preferências atuais.'
        : null,
  };
}

const juniorStages = ['INTERNSHIP', 'TRAINEE', 'ENTRY_LEVEL', 'GRADUATE', 'ASSOCIATE', 'ENGINEER_I', 'LEVEL_1', 'JUNIOR'];
const juniorBoost = (seniority: Opportunity['details']['seniority']) =>
  juniorStages.includes(seniority) ? 5 : 0;

/** Bounded tie-breaker: feedback can move items inside a status tier only, never across tiers. */
export function feedbackAdjustment(signal?: FeedbackSignal | null): number {
  if (!signal) return 0;
  return Math.max(-10, Math.min(10, Math.round(signal.score / 10)));
}

/**
 * Dashboard ordering: status tier first, then score/technical relevance and junior boost inside the tier,
 * with feedback as a bounded (±10) tie-breaker that can never cross into another tier.
 */
export function rankOpportunity(o: Opportunity, preferences: Preferences): number {
  const boost = juniorBoost(o.details.seniority);
  const adjustment = feedbackAdjustment(o.feedback);
  const tier = (level: number, within = 0) => level * 1000 + Math.max(0, within) + boost + adjustment;
  if (o.match.status === 'excluded') return -100;
  if (o.match.status === 'not_recommended') return 1000;
  if (o.match.status === 'incomplete') return tier(2);
  if (isPromisingForMe(o, preferences)) return tier(5, (o.match.technicalRelevance ?? 60) - 60);
  if (o.match.status === 'stretch') return tier(4);
  if (o.match.status === 'review_required') return tier(3);
  if (o.match.status === 'good_match') return tier(6, (o.match.score ?? 65) - 65);
  return tier(7, (o.match.score ?? 85) - 85);
}

export function filterOpportunities(
  items: readonly Opportunity[],
  filters: OpportunityFilters,
  preferences: Preferences,
  label: (s: string) => string,
  now: number,
): Opportunity[] {
  return items.filter(
    (o) =>
      o.state === filters.state &&
      (filters.evaluation === 'for_me'
        ? matchesEvaluation('best', o, now) || isPromisingForMe(o, preferences)
        : filters.evaluation === 'promising'
          ? !o.closedAt && isPromisingForMe(o, preferences)
          : matchesEvaluation(filters.evaluation, o, now)) &&
      matchesExperience(filters.experience, o, preferences.years) &&
      matchesRole(filters.role, o, preferences) &&
      matchesQuery(filters.query, o, label),
  );
}
