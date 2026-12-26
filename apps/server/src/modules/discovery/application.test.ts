import { expect, test } from 'vitest';
import { buildApplicationChecklist } from './application.ts';

type Input = Parameters<typeof buildApplicationChecklist>[0];

const base: Input = {
  state: 'new',
  match: { status: 'recommended', exclusions: [] },
  closedAt: null,
  versions: [],
  manualTicks: [],
};

const conditions = (overrides: Partial<Input>) =>
  buildApplicationChecklist({ ...base, ...overrides }).find((entry) => entry.id === 'conditions')!;

test('checklist conditions are done only for confirmed compatible evaluations', () => {
  expect(conditions({})).toMatchObject({ done: true, blocked: false });
  expect(conditions({ match: { status: 'good_match', exclusions: [] } })).toMatchObject({
    done: true,
    blocked: false,
  });
  for (const status of ['stretch', 'not_recommended', 'review_required', 'incomplete'] as const) {
    expect(conditions({ match: { status, exclusions: [] } })).toMatchObject({
      done: false,
      blocked: false,
    });
  }
  expect(conditions({ match: { status: 'excluded', exclusions: ['Trabalho não remunerado'] } })).toMatchObject({
    done: false,
    blocked: true,
  });
  expect(conditions({ closedAt: 123 })).toMatchObject({ done: false, blocked: true });
});

test('checklist derives CV, applied and manual ticks without inventing progress', () => {
  const checklist = buildApplicationChecklist({
    ...base,
    state: 'applied',
    versions: [{ status: 'draft' }, { status: 'approved' }],
    manualTicks: [{ item: 'documents_ready', checkedAt: 900 }],
  });
  expect(checklist).toEqual([
    { id: 'conditions', done: true, blocked: false, manual: false, updatedAt: null },
    { id: 'listing_reviewed', done: false, blocked: false, manual: true, updatedAt: null },
    { id: 'cv', done: true, blocked: false, manual: false, updatedAt: null },
    { id: 'documents_ready', done: true, blocked: false, manual: true, updatedAt: 900 },
    { id: 'applied', done: true, blocked: false, manual: false, updatedAt: null },
  ]);
  expect(
    buildApplicationChecklist({ ...base, versions: [{ status: 'draft' }] }).find((entry) => entry.id === 'cv')
      ?.done,
  ).toBe(false);
});
