import { expect, test } from 'vitest';
import { defaults, emptyDetails, type Opportunity } from '@jobfinder/shared';
import {
  feedbackAdjustment,
  filterOpportunities,
  matchGuidance,
  isPromisingForMe,
  matchesEvaluation,
  matchesExperience,
  matchesQuery,
  matchesRole,
  portals,
  publishedToday,
  rankOpportunity,
  type OpportunityFilters,
} from './search.ts';
const item: Opportunity = {
  source: 'Cloudflare',
  id: '1',
  details: { ...emptyDetails, role: 'BACKEND_DEVELOPMENT', seniority: 'JUNIOR', skills: ['LINUX'] },
  added: 1,
  published: null,
  state: 'new',
  match: {
    score: null,
    coverage: 0,
    technicalRelevance: null,
    technicalCoverage: 0,
    eligibility: 'unknown',
    status: 'incomplete',
    questions: [],
    exclusions: [],
    reasons: [],
  },
};
test('preferred functions follow the profile across companies', () => {
  expect(matchesRole('preferred', item, defaults)).toBe(true);
  expect(matchesRole('preferred', { ...item, source: 'Jobicy' }, { ...defaults, roles: ['DEVOPS'] })).toBe(false);
  expect(matchesRole('all', item, defaults)).toBe(true);
  expect(matchesRole('DEVOPS', item, defaults)).toBe(false);
  expect(matchesRole('unknown', { ...item, details: emptyDetails }, defaults)).toBe(true);
});
test('matches accents and multiple words in any order', () => {
  expect(matchesQuery('linux júnior backend', item, (s) => s)).toBe(true);
  expect(matchesQuery('linux kotlin', item, (s) => s)).toBe(false);
});
test('selected role goes to each portal', () => {
  for (const [, url] of portals('APPLICATION_SUPPORT', defaults))
    expect(decodeURIComponent(url)).toContain('Application Support');
});

test('published today follows Europe/Lisbon date', () => {
  const now = Date.parse('2026-12-19T23:30:00Z');
  expect(publishedToday({ ...item, published: Date.parse('2026-12-19T12:00:00Z') }, now)).toBe(true);
  expect(publishedToday({ ...item, published: Date.parse('2026-12-18T23:30:00Z') }, now)).toBe(false);
});

type Requirement = 'REQUIRED' | 'PREFERRED' | 'OPTIONAL' | 'UNKNOWN';
const requirement = (min: number, level: Requirement): Opportunity['details']['experienceRequirements'] => [
  { area: 'GENERAL', min, max: null, requirement: level },
];
const make = (
  status: Opportunity['match']['status'],
  details: Partial<Opportunity['details']> = {},
  extra: Partial<Opportunity> = {},
): Opportunity => ({
  ...item,
  details: { ...item.details, ...details },
  match: { ...item.match, status },
  ...extra,
});
const labels = (s: string) => s;

test('best matches include only recommended or good matches and exclude closed jobs', () => {
  for (const status of ['recommended', 'good_match'] as const)
    expect(matchesEvaluation('best', make(status), 0)).toBe(true);
  for (const status of ['stretch', 'review_required', 'incomplete', 'excluded', 'not_recommended'] as const)
    expect(matchesEvaluation('best', make(status), 0)).toBe(false);
  expect(matchesEvaluation('best', make('recommended', {}, { closedAt: 10 }), 0)).toBe(false);
  expect(matchesEvaluation('all', make('recommended', {}, { closedAt: 10 }), 0)).toBe(true);
  expect(matchesEvaluation('growth', make('stretch'), 0)).toBe(true);
  expect(matchesEvaluation('growth', make('review_required'), 0)).toBe(false);
  expect(matchesEvaluation('closed', make('stretch', {}, { closedAt: 10 }), 0)).toBe(true);
});

test('For me includes confirmed matches and relevant unknowns without calling them recommendations', () => {
  const confirmed = make('good_match');
  const promising = make('review_required', {}, {
    match: {
      ...item.match,
      status: 'review_required',
      eligibility: 'unknown',
      technicalRelevance: 80,
    },
  });
  const irrelevant = make('review_required', { role: 'FRONTEND_DEVELOPMENT' }, {
    match: { ...promising.match, technicalRelevance: 80 },
  });
  const noEvidence = make('review_required', {}, {
    match: { ...promising.match, technicalRelevance: 40 },
  });
  expect(isPromisingForMe(promising, defaults)).toBe(true);
  expect(isPromisingForMe(irrelevant, defaults)).toBe(false);
  expect(isPromisingForMe(noEvidence, defaults)).toBe(false);
  const filtered = filterOpportunities(
    [confirmed, promising, irrelevant, noEvidence],
    { state: 'new', evaluation: 'for_me', experience: 'any', role: 'preferred', query: '' },
    defaults,
    labels,
    0,
  );
  expect(filtered).toEqual([confirmed, promising]);
});

test('414 synthetic listings surface junior matches and promising unknowns without senior noise', () => {
  const seniors = Array.from({ length: 200 }, (_, index) =>
    make('excluded', { seniority: 'SENIOR' }, { id: `senior-${index}` }),
  );
  const junior = Array.from({ length: 5 }, (_, index) =>
    make('good_match', {}, { id: `junior-${index}`, source: ['Cloudflare', 'Feedzai', 'Jobicy', 'Zego', 'Talkdesk'][index] as Opportunity['source'] }),
  );
  const promising = Array.from({ length: 5 }, (_, index) =>
    make('review_required', {}, {
      id: `promising-${index}`,
      match: { ...item.match, status: 'review_required', eligibility: 'unknown', technicalRelevance: 80 },
    }),
  );
  const incomplete = Array.from({ length: 204 }, (_, index) =>
    make('incomplete', { role: null, skills: [], seniority: 'UNKNOWN' }, { id: `incomplete-${index}` }),
  );
  const benchmark = [...seniors, ...junior, ...promising, ...incomplete];
  expect(benchmark).toHaveLength(414);
  const results = filterOpportunities(
    benchmark,
    { state: 'new', evaluation: 'for_me', experience: 'any', role: 'preferred', query: '' },
    defaults,
    labels,
    0,
  );
  expect(results).toHaveLength(10);
  expect(results.map(({ id }) => id)).toEqual([...junior, ...promising].map(({ id }) => id));
  expect(
    filterOpportunities(
      benchmark,
      { state: 'new', evaluation: 'best', experience: 'any', role: 'preferred', query: '' },
      defaults,
      labels,
      0,
    ),
  ).toHaveLength(5);
});

test('a five-year mandatory requirement is excluded from best matches for a zero-year profile but reachable', () => {
  const five = make('excluded', { experienceRequirements: requirement(5, 'REQUIRED'), yearsRequired: 5 });
  const profile = { ...defaults, years: 0 };
  const run = (filters: Partial<OpportunityFilters>) =>
    filterOpportunities(
      [five],
      { state: 'new', evaluation: 'all', experience: 'any', role: 'preferred', query: '', ...filters },
      profile,
      labels,
      0,
    );
  expect(matchesEvaluation('best', five, 0)).toBe(false);
  expect(matchesExperience('within', five, 0)).toBe(false);
  expect(matchesExperience('above', five, 0)).toBe(true);
  expect(matchesExperience('four_plus', five, 0)).toBe(true);
  expect(matchesExperience('unknown', five, 0)).toBe(false);
  expect(run({ evaluation: 'best' })).toEqual([]);
  expect(run({ evaluation: 'excluded' })).toEqual([five]);
  expect(run({ experience: 'within' })).toEqual([]);
  expect(run({ experience: 'above' })).toEqual([five]);
  expect(run({ experience: 'four_plus' })).toEqual([five]);
});

test('preferred and optional five-year experience is not mandatory, excluded or unknown', () => {
  const profile = { ...defaults, years: 0 };
  for (const level of ['PREFERRED', 'OPTIONAL'] as const) {
    const job = make('recommended', { experienceRequirements: requirement(5, level), yearsRequired: null });
    expect(matchesExperience('within', job, 0)).toBe(true);
    expect(matchesExperience('above', job, 0)).toBe(false);
    expect(matchesExperience('four_plus', job, 0)).toBe(false);
    expect(matchesExperience('unknown', job, 0)).toBe(false);
    expect(
      filterOpportunities(
        [job],
        { state: 'new', evaluation: 'best', experience: 'within', role: 'preferred', query: '' },
        profile,
        labels,
        0,
      ),
    ).toEqual([job]);
  }
});

test('unanalysed and unconfirmed experience stays unknown and is never treated as required', () => {
  const unanalysed = make('incomplete', { experienceRequirements: [], yearsRequired: null });
  const unconfirmed = make('review_required', {
    experienceRequirements: requirement(5, 'UNKNOWN'),
    yearsRequired: null,
  });
  const mixed = make('review_required', {
    experienceRequirements: [
      { area: 'IT_SUPPORT', min: 2, max: null, requirement: 'REQUIRED' },
      { area: 'GENERAL', min: 5, max: null, requirement: 'UNKNOWN' },
    ],
    yearsRequired: null,
  });
  for (const job of [unanalysed, unconfirmed]) {
    expect(matchesExperience('unknown', job, 0)).toBe(true);
    expect(matchesExperience('within', job, 0)).toBe(false);
    expect(matchesExperience('above', job, 0)).toBe(false);
    expect(matchesExperience('four_plus', job, 0)).toBe(false);
  }
  expect(matchesExperience('unknown', mixed, 0)).toBe(true);
  expect(matchesExperience('within', mixed, 0)).toBe(false);
  expect(matchesExperience('above', mixed, 0)).toBe(true);
  expect(matchesExperience('four_plus', mixed, 0)).toBe(false);
});

test('experience filter combines with state, role, text search and closed jobs', () => {
  const fiveNew = make(
    'excluded',
    { role: 'BACKEND_DEVELOPMENT', skills: ['LINUX'], experienceRequirements: requirement(5, 'REQUIRED'), yearsRequired: 5 },
    { id: '1', state: 'new' },
  );
  const twoSaved = make(
    'stretch',
    { role: 'BACKEND_DEVELOPMENT', skills: ['LINUX'], experienceRequirements: requirement(2, 'REQUIRED'), yearsRequired: 2 },
    { id: '2', state: 'saved' },
  );
  const fiveClosed = make(
    'excluded',
    { role: 'BACKEND_DEVELOPMENT', skills: ['LINUX'], experienceRequirements: requirement(5, 'REQUIRED'), yearsRequired: 5 },
    { id: '3', state: 'new', closedAt: 10 },
  );
  const preferredNew = make(
    'recommended',
    { role: 'BACKEND_DEVELOPMENT', skills: ['LINUX'], experienceRequirements: requirement(5, 'PREFERRED'), yearsRequired: null },
    { id: '4', state: 'new' },
  );
  const otherRole = make(
    'recommended',
    { role: 'FRONTEND_DEVELOPMENT', skills: ['REACT'], experienceRequirements: requirement(1, 'REQUIRED'), yearsRequired: 1 },
    { id: '5', state: 'new' },
  );
  const items = [fiveNew, twoSaved, fiveClosed, preferredNew, otherRole];
  const profile = { ...defaults, years: 0 };
  const run = (filters: Partial<OpportunityFilters>) =>
    filterOpportunities(
      items,
      { state: 'new', evaluation: 'all', experience: 'any', role: 'preferred', query: '', ...filters },
      profile,
      labels,
      0,
    );
  expect(run({ experience: 'four_plus', query: 'linux backend' })).toEqual([fiveNew, fiveClosed]);
  expect(run({ experience: 'above', query: 'linux backend' })).toEqual([fiveNew, fiveClosed]);
  expect(run({ state: 'saved', experience: 'above', query: 'linux backend' })).toEqual([twoSaved]);
  expect(run({ evaluation: 'closed', experience: 'four_plus' })).toEqual([fiveClosed]);
  expect(run({ experience: 'within', query: 'linux backend' })).toEqual([preferredNew]);
  expect(run({ evaluation: 'best', experience: 'within', query: 'linux backend' })).toEqual([preferredNew]);
  expect(run({ role: 'FRONTEND_DEVELOPMENT', query: 'react' })).toEqual([otherRole]);
  expect(run({ query: 'linux backend' })).toEqual([fiveNew, fiveClosed, preferredNew]);
});

test('feedback only breaks ties within status tiers and never resurrects excluded or unconfirmed jobs', () => {
  expect(feedbackAdjustment(undefined)).toBe(0);
  expect(feedbackAdjustment({ score: 100, reason: 'x' })).toBe(10);
  expect(feedbackAdjustment({ score: -100, reason: 'x' })).toBe(-10);
  expect(feedbackAdjustment({ score: 44, reason: 'x' })).toBe(4);

  const withMatch = (
    status: Opportunity['match']['status'],
    match: Partial<Opportunity['match']> = {},
    extra: Partial<Opportunity> = {},
  ): Opportunity => ({
    ...item,
    details: { ...item.details, seniority: 'JUNIOR' },
    match: { ...item.match, status, ...match },
    ...extra,
  });

  const recommendedLow = withMatch('recommended', { score: 85 }, { feedback: { score: -100, reason: 'neg' } });
  const goodHigh = withMatch('good_match', { score: 84 }, { feedback: { score: 100, reason: 'pos' } });
  expect(rankOpportunity(recommendedLow, defaults)).toBeGreaterThan(rankOpportunity(goodHigh, defaults));

  const excluded = withMatch(
    'excluded',
    { score: null, eligibility: 'excluded', exclusions: ['Trabalho não remunerado'] },
    { feedback: { score: 100, reason: 'pos' } },
  );
  expect(rankOpportunity(excluded, defaults)).toBe(-100);
  expect(rankOpportunity(excluded, defaults)).toBeLessThan(rankOpportunity(goodHigh, defaults));

  const blocked = withMatch(
    'review_required',
    { eligibility: 'unknown', technicalRelevance: 80, questions: ['Confirmar regime e localização'] },
    { feedback: { score: 100, reason: 'pos' } },
  );
  expect(rankOpportunity(blocked, defaults)).toBeLessThan(rankOpportunity(goodHigh, defaults));
  expect(blocked.match.status).toBe('review_required');
  expect(blocked.match.questions).toHaveLength(1);

  const promisingMax = withMatch(
    'review_required',
    { eligibility: 'unknown', technicalRelevance: 100, questions: ['Confirmar regime'] },
    { feedback: { score: 100, reason: 'pos' } },
  );
  const goodMin = withMatch('good_match', { score: 65 }, { feedback: { score: -100, reason: 'neg' } });
  expect(rankOpportunity(promisingMax, defaults)).toBeLessThan(rankOpportunity(goodMin, defaults));
  expect(rankOpportunity(promisingMax, defaults)).toBeGreaterThan(rankOpportunity(blocked, defaults));

  const notRecommended = withMatch('not_recommended', { score: 95 });
  expect(rankOpportunity(notRecommended, defaults)).toBe(
    rankOpportunity({ ...notRecommended, feedback: { score: 100, reason: 'pos' } }, defaults),
  );

  const neutral = withMatch('good_match', { score: 70 });
  const liked = withMatch('good_match', { score: 70 }, { feedback: { score: 60, reason: 'pos' } });
  const disliked = withMatch('good_match', { score: 70 }, { feedback: { score: -60, reason: 'neg' } });
  expect(rankOpportunity(liked, defaults)).toBeGreaterThan(rankOpportunity(neutral, defaults));
  expect(rankOpportunity(neutral, defaults)).toBeGreaterThan(rankOpportunity(disliked, defaults));
});

test('match guidance highlights blocking gaps and mismatch without treating scores as probabilities', () => {
  const match = (status: Opportunity['match']['status'], extra: Partial<Opportunity['match']> = {}) => ({
    ...item.match,
    status,
    questions: ['Confirmar experiência mínima'],
    ...extra,
  });
  const blocked = matchGuidance(match('review_required'));
  expect(blocked).toMatchObject({
    blockedConfirmation: true,
    confirmHeading: 'Lacunas que impedem confirmação',
  });
  expect(blocked.confirmNote).toContain('não pode ser considerada uma recomendação confirmada');
  expect(matchGuidance(match('incomplete')).blockedConfirmation).toBe(true);

  const good = matchGuidance(match('good_match', { questions: [] }));
  expect(good).toMatchObject({
    blockedConfirmation: false,
    confirmHeading: 'Pontos a confirmar',
    confirmNote: null,
    mismatchNote: null,
  });

  expect(matchGuidance(match('not_recommended', { score: 85 })).mismatchNote).toContain('fora das preferências');
  expect(matchGuidance(match('not_recommended', { score: 40 })).mismatchNote).toBeNull();
});
