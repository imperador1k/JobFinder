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
    status: 'good_match',
    score: 100,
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
  expect(check({ yearsRequired: 1 }).status).toBe('stretch');
  expect(check({ yearsRequired: 1 }).score).toBe(95);
});
test('four or more required professional years are excluded', () => {
  expect(check({ yearsRequired: 4 })).toMatchObject({ score: null, status: 'excluded' });
  expect(check({ yearsRequired: 3 }).status).toBe('stretch');
});
test('PagerDuty-style mandatory requirements exclude despite low evidence and missing salary', () => {
  const result = evaluate(
    {
      ...emptyDetails,
      role: 'SYSTEMS_ADMINISTRATION',
      seniority: 'ENGINEER_II',
      experienceRequirements: [
        { area: 'IT_SUPPORT', min: 5, max: null, requirement: 'REQUIRED' },
        { area: 'SYSTEMS_ADMINISTRATION', min: 3, max: 5, requirement: 'REQUIRED' },
      ],
    },
    defaults,
  );
  expect(result).toMatchObject({ status: 'excluded', eligibility: 'excluded', score: null });
  expect(result.exclusions).toContain('Exige quatro ou mais anos de experiência profissional');
});
test('preferred four-year experience is not a hard exclusion', () => {
  expect(check({
    experienceRequirements: [{ area: 'IT_SUPPORT', min: 5, max: null, requirement: 'PREFERRED' }],
  })).not.toMatchObject({ status: 'excluded' });
});
test('approved project skills contribute technical evidence but not professional years', () => {
  const evidence = {
    skills: ['LINUX'],
    professionalSkills: [],
    projectSkills: ['LINUX'],
    education: [],
    languages: [],
  };
  const result = evaluate(
    { ...ideal, skills: ['LINUX'], yearsRequired: 1, experienceRequirements: [] },
    defaults,
    evidence,
  );
  expect(result.technicalRelevance).toBe(88);
  expect(result.status).toBe('stretch');
});
test('missing pay and schedule are flagged but never remove a suitable junior role', () => {
  const result = check({ contract: 'professional_internship', paid: 'unknown', hours: 'unknown' });
  expect(result.status).not.toBe('excluded');
  expect(['recommended', 'good_match']).toContain(result.status);
  expect(result.questions).toContain('Verificar salário-base, carga horária e mínimo aplicável');
  expect(result.exclusions).toEqual([]);
});

test('a confirmed refusal of finalists is a hard incompatibility', () => {
  expect(check({ finalYear: 'no' })).toMatchObject({ status: 'excluded', score: null });
  expect(check({ finalYear: 'no' }).exclusions).toContain('Não admite finalistas. Verificar data de entrada');
});

test('intermediate roles are stretch, never best matches, and unknown stages stay unconfirmed', () => {
  expect(check({ seniority: 'MID' })).toMatchObject({ status: 'stretch', eligibility: 'stretch' });
  expect(check({ seniority: 'ENGINEER_II' })).toMatchObject({ status: 'stretch', eligibility: 'stretch' });
  expect(check({ seniority: 'UNKNOWN' })).toMatchObject({ status: 'review_required', eligibility: 'unknown' });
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

test('preferred five-year experience never blocks a zero-year recommendation', () => {
  const result = evaluate(
    {
      ...ideal,
      yearsRequired: null,
      experienceRequirements: [{ area: 'IT_SUPPORT', min: 5, max: null, requirement: 'PREFERRED' }],
    },
    { ...defaults, years: 0 },
  );
  expect(result).toMatchObject({ status: 'recommended', score: 100, eligibility: 'eligible', exclusions: [] });
  expect(result.questions.join()).not.toContain('Experiência obrigatória');
});

test('unknown experience stays unconfirmed and is never invented as a four-year requirement', () => {
  const result = evaluate(
    {
      ...ideal,
      yearsRequired: null,
      experienceRequirements: [
        { area: 'IT_SUPPORT', min: 2, max: null, requirement: 'REQUIRED' },
        { area: 'GENERAL', min: 5, max: null, requirement: 'UNKNOWN' },
      ],
    },
    { ...defaults, years: 0 },
  );
  expect(result).toMatchObject({ status: 'review_required', eligibility: 'unknown', exclusions: [] });
  expect(result.questions).toContain('Confirmar experiência mínima');
  expect(result.exclusions.join()).not.toContain('quatro ou mais');
});
