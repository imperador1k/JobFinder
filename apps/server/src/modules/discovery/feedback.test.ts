import { emptyDetails, type Details, type Opportunity } from '@jobfinder/shared';
import { expect, test } from 'vitest';
import { applyFeedback } from './feedback.ts';

const base: Opportunity = {
  source: 'Cloudflare',
  id: '1',
  details: {
    ...emptyDetails,
    role: 'BACKEND_DEVELOPMENT',
    seniority: 'JUNIOR',
    skills: ['NODEJS'],
    model: 'remote',
  },
  added: 100,
  published: null,
  state: 'new',
  match: {
    score: 90,
    coverage: 100,
    technicalRelevance: 80,
    technicalCoverage: 100,
    eligibility: 'eligible',
    status: 'recommended',
    reasons: [],
    questions: [],
    exclusions: [],
  },
};

const make = (id: string, extra: Partial<Opportunity> = {}, details: Partial<Details> = {}): Opportunity => ({
  ...base,
  id,
  details: { ...base.details, ...details },
  ...extra,
});

test('no feedback signals are created without explicit decisions', () => {
  const items = [make('1'), make('2'), make('3', { state: 'new' })];
  const result = applyFeedback(items);
  expect(result.summary).toEqual({ positive: 0, negative: 0, active: false });
  expect(result.items.every((item) => item.feedback === undefined)).toBe(true);
  expect(result.items).toEqual(items);
});

test('saved and applied vacancies create positive similarity and ignored ones negative, without annotating excluded or decided items', () => {
  const items = [
    make('saved', { state: 'saved' }),
    make('applied', { state: 'applied' }),
    make('ignored', { state: 'ignored' }, { role: 'FRONTEND_DEVELOPMENT', skills: ['REACT'], model: 'on_site' }),
    make('similar-new'),
    make('similar-ignored', {}, { role: 'FRONTEND_DEVELOPMENT', skills: ['REACT'], model: 'on_site' }),
    make('blocked-similar', {
      match: {
        ...base.match,
        status: 'review_required',
        eligibility: 'unknown',
        questions: ['Confirmar regime e localização'],
      },
    }),
    make('excluded-similar', {
      match: {
        ...base.match,
        status: 'excluded',
        eligibility: 'excluded',
        score: null,
        exclusions: ['Trabalho não remunerado'],
      },
    }),
    make('closed-similar', { closedAt: 500 }),
    make('incomplete-similar', {
      match: { ...base.match, status: 'incomplete', eligibility: 'unknown', score: null },
    }),
    make('neutral', {}, { role: null, skills: [], model: 'unknown' }),
  ];
  const result = applyFeedback(items);
  expect(result.summary).toEqual({ positive: 2, negative: 1, active: true });

  const similarNew = result.items.find((item) => item.id === 'similar-new')!;
  expect(similarNew.feedback?.score).toBe(90);
  expect(similarNew.feedback?.reason).toContain('guardaste');

  const similarIgnored = result.items.find((item) => item.id === 'similar-ignored')!;
  expect(similarIgnored.feedback?.score).toBe(-90);
  expect(similarIgnored.feedback?.reason).toContain('ignoraste');

  const blocked = result.items.find((item) => item.id === 'blocked-similar')!;
  expect(blocked.feedback?.score).toBe(90);
  expect(blocked.match).toEqual(items.find((item) => item.id === 'blocked-similar')!.match);

  for (const id of ['saved', 'applied', 'ignored', 'excluded-similar', 'closed-similar', 'incomplete-similar', 'neutral']) {
    expect(result.items.find((item) => item.id === id)?.feedback).toBeUndefined();
  }
});

test('ties stay neutral, applied outweighs ignored and input items are not mutated', () => {
  const saved = make('saved', { state: 'saved' });
  const ignored = make('ignored', { state: 'ignored' });
  const newItem = make('new');
  const tie = applyFeedback([saved, ignored, newItem]);
  expect(tie.summary).toEqual({ positive: 1, negative: 1, active: true });
  expect(tie.items.find((item) => item.id === 'new')?.feedback).toBeUndefined();

  const applied = make('applied', { state: 'applied' });
  const ignoredAgain = make('ignored-again', { state: 'ignored' });
  const newAgain = make('new-again');
  const weighted = applyFeedback([applied, ignoredAgain, newAgain]);
  expect(weighted.items.find((item) => item.id === 'new-again')?.feedback?.score).toBe(90);

  expect(saved.feedback).toBeUndefined();
  expect(newItem.feedback).toBeUndefined();
  expect(newItem.match).toEqual(base.match);
});
