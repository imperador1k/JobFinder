import { expect, test } from 'vitest';
import { defaults, emptyDetails, type Opportunity } from '@jobfinder/shared';
import { matchesQuery, matchesRole, portals, publishedToday } from './search.ts';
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
