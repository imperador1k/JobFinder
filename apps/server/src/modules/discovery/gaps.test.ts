import {
  defaults,
  emptyDetails,
  TECHNOLOGIES,
  type Details,
  type Match,
  type Opportunity,
} from '@jobfinder/shared';
import { expect, test } from 'vitest';
import { LEARNABLE_GAP_LIMIT, summarizeSkillGaps } from './gaps.ts';

const baseDetails: Details = {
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

const baseMatch: Match = {
  score: 90,
  coverage: 100,
  technicalRelevance: 80,
  technicalCoverage: 100,
  eligibility: 'eligible',
  status: 'recommended',
  reasons: [],
  questions: [],
  exclusions: [],
};

function item(
  id: string,
  overrides: {
    details?: Partial<Details>;
    match?: Partial<Match>;
    state?: Opportunity['state'];
    closedAt?: number | null;
  } = {},
): Opportunity {
  return {
    source: 'Cloudflare',
    id,
    details: { ...baseDetails, ...overrides.details },
    state: overrides.state ?? 'new',
    closedAt: overrides.closedAt ?? null,
    added: 1,
    published: null,
    match: { ...baseMatch, ...overrides.match },
  };
}

const evidence = {
  skills: ['NODEJS'],
  professionalSkills: ['NODEJS'],
  projectSkills: ['LINUX'],
  education: [],
  languages: [],
};

test('aggregates only learnable gaps from relevant roles and reports hard exclusions separately', () => {
  const items = [
    item('1', { details: { skills: ['NODEJS', 'DOCKER'] } }),
    item('2', {
      details: { skills: ['DOCKER', 'KUBERNETES'] },
      match: { status: 'review_required', eligibility: 'unknown', questions: ['Confirmar regime e localização'] },
    }),
    item('3', { details: { skills: ['TERRAFORM'] }, closedAt: 500 }),
    item('4', { details: { skills: ['ANGULAR'] }, state: 'ignored' }),
    item('5', { details: { role: 'FRONTEND_DEVELOPMENT', skills: ['REACT'] } }),
    item('6', { details: { role: null, skills: ['PHP'] }, match: { status: 'incomplete', eligibility: 'unknown' } }),
    item('7', {
      details: { skills: ['RUBY', 'AWS'] },
      match: {
        status: 'excluded',
        eligibility: 'excluded',
        score: null,
        exclusions: ['Exige quatro ou mais anos de experiência profissional', 'Trabalho não remunerado'],
      },
    }),
    item('8', {
      details: { skills: ['KUBERNETES'] },
      match: {
        status: 'excluded',
        eligibility: 'excluded',
        score: null,
        exclusions: ['Função sénior ou de liderança'],
      },
    }),
  ];

  expect(summarizeSkillGaps(items, defaults, evidence)).toEqual({
    profileAvailable: true,
    considered: 2,
    withGaps: 2,
    learnable: [
      {
        skill: 'DOCKER',
        label: 'Docker',
        topic: 'Estudar e praticar Docker',
        opportunities: 2,
        share: 100,
      },
      {
        skill: 'KUBERNETES',
        label: 'Kubernetes',
        topic: 'Estudar e praticar Kubernetes',
        opportunities: 1,
        share: 50,
      },
    ],
    hardExclusions: {
      opportunities: 2,
      categories: [
        { category: 'SENIORITY', opportunities: 1 },
        { category: 'EXPERIENCE', opportunities: 1 },
        { category: 'UNPAID', opportunities: 1 },
      ],
    },
  });
});

test('uses profile and project evidence and never invents gaps without an approved profile', () => {
  const items = [
    item('1', { details: { skills: ['NODEJS', 'DOCKER', 'KUBERNETES'] } }),
    item('2', { details: { skills: ['NODEJS'] } }),
    item('3', {
      details: { skills: ['RUBY'] },
      match: { status: 'excluded', eligibility: 'excluded', score: null, exclusions: ['Trabalho não remunerado'] },
    }),
  ];

  expect(summarizeSkillGaps(items, defaults)).toEqual({
    profileAvailable: false,
    considered: 2,
    withGaps: 0,
    learnable: [],
    hardExclusions: { opportunities: 1, categories: [{ category: 'UNPAID', opportunities: 1 }] },
  });

  expect(
    summarizeSkillGaps(items, defaults, {
      skills: ['NODEJS'],
      professionalSkills: [],
      projectSkills: ['DOCKER'],
      education: [],
      languages: [],
    }),
  ).toEqual({
    profileAvailable: true,
    considered: 2,
    withGaps: 1,
    learnable: [
      {
        skill: 'KUBERNETES',
        label: 'Kubernetes',
        topic: 'Estudar e praticar Kubernetes',
        opportunities: 1,
        share: 50,
      },
    ],
    hardExclusions: { opportunities: 1, categories: [{ category: 'UNPAID', opportunities: 1 }] },
  });
});

test('is bounded and deterministically ordered when gaps tie', () => {
  const items = TECHNOLOGIES.map((skill, index) =>
    item(String(index + 1), { details: { skills: [skill] } }),
  );
  const summary = summarizeSkillGaps(items, defaults, {
    skills: [],
    professionalSkills: [],
    projectSkills: [],
    education: [],
    languages: [],
  });
  expect(summary.considered).toBe(TECHNOLOGIES.length);
  expect(summary.withGaps).toBe(TECHNOLOGIES.length);
  expect(summary.learnable).toHaveLength(LEARNABLE_GAP_LIMIT);
  const codes = summary.learnable.map((gap) => gap.skill);
  expect(codes).toEqual([...codes].sort());
  expect(codes).toEqual([...TECHNOLOGIES].sort().slice(0, LEARNABLE_GAP_LIMIT));
});
