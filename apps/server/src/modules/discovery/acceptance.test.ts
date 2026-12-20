import { describe, expect, test } from 'vitest';
import { defaults, emptyDetails, type Details } from '@jobfinder/shared';
import { extractFacts } from '../facts/extract-facts.ts';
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
const check = (patch: Partial<Details>, profile = defaults) => evaluate({ ...ideal, ...patch }, profile);
const best = (patch: Partial<Details>) => ['recommended', 'good_match'].includes(check(patch).status);
const required = (min: number, requirement: 'REQUIRED' | 'PREFERRED' | 'OPTIONAL' | 'UNKNOWN') =>
  [{ area: 'GENERAL' as const, min, max: null, requirement }];

describe('acceptance: junior-first eligibility and recommendations', () => {
  test('1. explicit no-experience junior role is recommended', () => {
    expect(check({}, { ...defaults, years: 0 })).toMatchObject({
      status: 'recommended',
      eligibility: 'eligible',
      exclusions: [],
    });
  });

  test('2. one mandatory year is progression, never a best match', () => {
    expect(check({ experienceRequirements: required(1, 'REQUIRED'), yearsRequired: 1 })).toMatchObject({
      status: 'stretch',
      eligibility: 'stretch',
    });
    expect(best({ experienceRequirements: required(1, 'REQUIRED'), yearsRequired: 1 })).toBe(false);
  });

  test('3. two mandatory years stay progression', () => {
    expect(check({ experienceRequirements: required(2, 'REQUIRED'), yearsRequired: 2 }).status).toBe('stretch');
  });

  test('4. three mandatory years stay progression and never reach best', () => {
    expect(check({ experienceRequirements: required(3, 'REQUIRED'), yearsRequired: 3 }).status).toBe('stretch');
  });

  test('5. four or more mandatory years are excluded', () => {
    const result = check({ experienceRequirements: required(4, 'REQUIRED'), yearsRequired: 4 });
    expect(result).toMatchObject({ status: 'excluded', eligibility: 'excluded', score: null });
    expect(result.exclusions).toContain('Exige quatro ou mais anos de experiência profissional');
  });

  test('6. preferred five-year experience never blocks or subtracts points', () => {
    const result = check(
      { yearsRequired: null, experienceRequirements: required(5, 'PREFERRED') },
      { ...defaults, years: 0 },
    );
    expect(result).toMatchObject({ status: 'recommended', eligibility: 'eligible', score: 100 });
    expect(result.exclusions).toEqual([]);
  });

  test('7. optional five-year experience never blocks', () => {
    expect(
      check({ yearsRequired: null, experienceRequirements: required(5, 'OPTIONAL') }).status,
    ).toBe('recommended');
  });

  test('8. unknown mandatory experience prevents a confirmed recommendation', () => {
    expect(
      check({ yearsRequired: null, experienceRequirements: required(5, 'UNKNOWN') }),
    ).toMatchObject({ status: 'review_required', eligibility: 'unknown', exclusions: [] });
  });

  test('9. mixed known two years plus unknown entry is unconfirmed, never four-year excluded', () => {
    const result = check({
      yearsRequired: null,
      experienceRequirements: [
        { area: 'IT_SUPPORT', min: 2, max: null, requirement: 'REQUIRED' },
        { area: 'GENERAL', min: 5, max: null, requirement: 'UNKNOWN' },
      ],
    });
    expect(result.status).toBe('review_required');
    expect(result.exclusions.join()).not.toContain('quatro ou mais');
  });

  test('10. confirmed senior or leadership titles are excluded', () => {
    for (const seniority of ['SENIOR', 'STAFF', 'LEAD', 'PRINCIPAL', 'MANAGER', 'DIRECTOR'] as const)
      expect(check({ seniority })).toMatchObject({ status: 'excluded', eligibility: 'excluded' });
  });

  test('11. intermediate roles are progression, never ranked with best matches', () => {
    for (const seniority of ['MID', 'ENGINEER_II', 'ENGINEER_III', 'LEVEL_2', 'LEVEL_3'] as const) {
      const result = check({ seniority });
      expect(result.status).toBe('stretch');
      expect(result.eligibility).toBe('stretch');
    }
  });

  test('12. unknown career stage stays unconfirmed, not excluded', () => {
    expect(check({ seniority: 'UNKNOWN' })).toMatchObject({
      status: 'review_required',
      eligibility: 'unknown',
      exclusions: [],
    });
  });

  test('13. missing salary and schedule never remove an otherwise suitable junior role', () => {
    const result = check({ paid: 'unknown', minimumConfirmed: 'unknown', hours: 'unknown', end: null });
    expect(result.exclusions).toEqual([]);
    expect(['recommended', 'good_match']).toContain(result.status);
    expect(result.questions).toContain('Verificar salário-base, carga horária e mínimo aplicável');
  });

  test('14. internship without confirmed pay is flagged, not excluded', () => {
    const result = check({ contract: 'professional_internship', paid: 'unknown' });
    expect(result.exclusions).toEqual([]);
    expect(['recommended', 'good_match']).toContain(result.status);
  });

  test('15. confirmed unpaid work is excluded', () => {
    expect(check({ paid: 'no' }).status).toBe('excluded');
  });

  test('16. rotating, night or regular on-call schedules are hard exclusions', () => {
    for (const hours of ['rotating', 'night', 'regular_on_call'] as const)
      expect(check({ hours }).status).toBe('excluded');
  });

  test('17. remote role that does not allow Portugal is excluded', () => {
    expect(check({ model: 'remote', portugal: 'no' }).status).toBe('excluded');
  });

  test('18. remote role with unconfirmed hiring country needs confirmation', () => {
    expect(check({ model: 'remote', portugal: 'unknown' })).toMatchObject({
      status: 'review_required',
      exclusions: [],
    });
  });

  test('19. hybrid role outside preferred districts is excluded; remote is not', () => {
    expect(check({ model: 'hybrid', district: 'PORTO' }).status).toBe('excluded');
    expect(check({ model: 'remote', district: 'PORTO' }).status).toBe('recommended');
  });

  test('20. confirmed refusal of finalists is excluded', () => {
    expect(check({ finalYear: 'no' }).status).toBe('excluded');
  });
});

describe('acceptance: mixed titles are never blindly classified as senior', () => {
  test('Junior/Senior Developer stays ambiguous instead of senior', () => {
    const facts = extractFacts({ title: 'Junior/Senior Developer', description: '' });
    expect(facts.seniority).not.toBe('SENIOR');
    expect(facts.seniority).not.toBe('LEAD');
    expect(facts.seniority).toBe('UNKNOWN');
  });

  test('Software Engineer I/II is read at the lower entry level, never as middle or senior', () => {
    const facts = extractFacts({ title: 'Software Engineer I/II', description: '' });
    expect(facts.seniority).toBe('ENGINEER_I');
    expect(['MID', 'ENGINEER_II', 'ENGINEER_III', 'SENIOR', 'STAFF', 'LEAD']).not.toContain(facts.seniority);
  });

  test('Graduate Software Engineer is junior-friendly', () => {
    const facts = extractFacts({ title: 'Graduate Software Engineer', description: '' });
    expect(facts.seniority).toBe('GRADUATE');
  });

  test('Associate Systems Engineer is junior-friendly', () => {
    const facts = extractFacts({ title: 'Associate Systems Engineer', description: '' });
    expect(facts.seniority).toBe('ASSOCIATE');
  });
});
