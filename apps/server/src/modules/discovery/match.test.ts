import { test, expect } from 'vitest';
import { defaults, emptyDetails, type Details } from '@jobfinder/shared';
import { evaluate } from './match.ts';

const ideal: Details = {
  ...emptyDetails,
  role: 'BACKEND_DEVELOPMENT',
  skills: ['NODEJS'],
  seniority: 'JUNIOR',
  finalYear: 'yes',
  yearsRequired: 0,
  model: 'remote',
  portugal: 'yes',
  period: 'classes',
  workload: 'full_time',
  hours: 'fixed',
  end: '16:30',
  contract: 'permanent',
  paid: 'yes',
  minimumConfirmed: 'yes',
};
const check = (patch: Partial<Details>) => evaluate({ ...ideal, ...patch }, defaults);

test('unknowns never earn points and title data alone is incomplete', () => {
  expect(evaluate(emptyDetails, defaults)).toMatchObject({ status: 'incomplete', coverage: 0, score: null });
  expect(
    evaluate({ ...emptyDetails, role: 'DEVOPS', seniority: 'JUNIOR', district: 'LISBOA', model: 'hybrid' }, defaults)
      .score,
  ).toBeNull();
  expect(check({})).toMatchObject({ status: 'recommended', score: 100, coverage: 100 });
  expect(check({ paid: 'unknown', minimumConfirmed: 'unknown', hours: 'unknown' })).toMatchObject({
    status: 'review_required',
    coverage: 70,
  });
});
test.each<Partial<Details>>([
  { paid: 'no' },
  { minimumConfirmed: 'no' },
  { seniority: 'LEAD' },
  { seniority: 'SENIOR' },
  { model: 'hybrid', district: 'PORTO' },
  { model: 'on_site', district: 'FARO' },
  { portugal: 'no' },
  { hours: 'rotating' },
  { hours: 'night' },
  { hours: 'regular_on_call' },
])('excludes %j', (patch) => {
  expect(check(patch)).toMatchObject({ score: null, status: 'excluded' });
});
test('remote eligibility matters more than office district', () => {
  expect(check({ district: 'PORTO' }).status).toBe('recommended');
  expect(check({ portugal: 'unknown' }).status).toBe('review_required');
});
test('professional years are independent of skills', () => {
  expect(check({ yearsRequired: 1 }).status).toBe('review_required');
  expect(check({ yearsRequired: 1 }).score).toBe(95);
});
test('four or more required professional years are excluded', () => {
  expect(check({ yearsRequired: 4 })).toMatchObject({ score: null, status: 'excluded' });
  expect(check({ yearsRequired: 3 }).status).toBe('review_required');
});
test('an internship cannot be recommended without pay confirmation', () => {
  expect(check({ contract: 'professional_internship', paid: 'unknown' }).status).toBe('review_required');
});
test('theory, travel, exams and practical classes have distinct consequences', () => {
  expect(check({ end: '18:00' }).questions.join()).toContain('teórica');
  expect(check({ end: '19:01' }).questions.join()).toContain('práticas');
  expect(check({ end: '19:01', period: 'exams_only' }).questions.join()).not.toContain('práticas');
  expect(check({ period: 'exams_only' }).questions.join()).toContain('exame');
  const commute = evaluate(
    { ...ideal, model: 'hybrid', district: 'LISBOA', end: '18:00', period: 'both' },
    { ...defaults, commute: 61 },
  );
  expect(commute.questions.join()).toContain('práticas');
  expect(commute.questions.join()).toContain('exame');
});
