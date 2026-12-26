import { expect, test } from 'vitest';
import type { CandidateProfile, Opportunity } from '@jobfinder/shared';
import { buildCoverLetter } from './cover-letter.ts';

const profile: CandidateProfile = {
  version: 2,
  personal: {
    fullName: 'Example Candidate',
    email: 'private@example.org',
    phone: '+351 900000000',
    location: 'Lisboa',
    linkedin: 'example',
    github: 'example',
  },
  headlines: [{ id: 'headline-1', title: 'Junior Developer', tags: ['NODEJS'] }],
  summaries: [],
  skills: [
    {
      id: 'skill-1',
      name: 'Node.js',
      category: 'Backend',
      projectIds: ['project-1'],
      professionalUse: false,
      includeInCv: true,
      tags: ['NODEJS'],
    },
  ],
  projects: [
    {
      id: 'project-1',
      name: 'Example API',
      category: 'personal_project',
      technologies: ['Node.js'],
      bullets: [{ id: 'bullet-1', text: 'Build a fictional local API.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['NODEJS', 'BACKEND_DEVELOPMENT'],
    },
    {
      id: 'project-2',
      name: 'Private Lab',
      category: 'homelab',
      technologies: ['Docker'],
      bullets: [],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'private',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['DOCKER'],
    },
  ],
  experience: [],
  education: [],
  languages: [],
};

const item = {
  source: 'Cloudflare' as const,
  id: '202',
  details: {
    role: 'BACKEND_DEVELOPMENT' as const,
    seniority: 'JUNIOR' as const,
    skills: ['NODEJS' as const, 'KUBERNETES' as const],
    district: null,
    model: 'remote' as const,
    portugal: 'yes' as const,
    contract: null,
    paid: 'yes' as const,
    minimumConfirmed: 'yes' as const,
    workload: 'unknown' as const,
    hours: 'unknown' as const,
    end: null,
    period: 'unknown' as const,
    yearsRequired: 0,
    experienceRequirements: [],
    finalYear: 'yes' as const,
  },
} satisfies Pick<Opportunity, 'source' | 'id' | 'details'>;

test('cover letter cites only evidenced skills and public CV entries without contact details', () => {
  const draft = buildCoverLetter(profile, item);
  expect(draft).not.toBeNull();
  expect(draft!.subject).toContain('Desenvolvimento backend');
  expect(draft!.subject).toContain('Cloudflare #202');
  expect(draft!.evidencedSkills).toEqual(['Node.js']);
  expect(draft!.gaps).toHaveLength(1);
  expect(draft!.gaps[0]).toMatch(/^Kubernetes:/);
  expect(draft!.body).toContain('Node.js');
  expect(draft!.body).toContain('Example API');
  expect(draft!.body).toMatch(/projeto pessoal/i);
  expect(draft!.body).not.toContain('Kubernetes');
  expect(draft!.body).not.toContain('Private Lab');
  expect(draft!.body).not.toMatch(/experiência profissional/i);
  expect(draft!.body).not.toContain('private@example.org');
  expect(draft!.body).not.toContain('900000000');
  expect(draft!.body).not.toContain('Lisboa');
  expect(draft!.body).not.toContain('linkedin');
  expect(draft!.body).not.toContain('github');
  expect(draft!.body).toContain('Example Candidate');
});

test('cover letter is unavailable without a known role and stays generic without evidence', () => {
  expect(buildCoverLetter(profile, { ...item, details: { ...item.details, role: null } })).toBeNull();
  const noEvidence = {
    ...profile,
    skills: [],
    projects: [],
    headlines: [],
    summaries: [],
  };
  const draft = buildCoverLetter(noEvidence, item);
  expect(draft).not.toBeNull();
  expect(draft!.evidencedSkills).toEqual([]);
  expect(draft!.gaps).toHaveLength(2);
  expect(draft!.body).toContain('O meu currículo detalha');
  expect(draft!.body).not.toContain('Node.js');
  expect(draft!.body).not.toContain('Kubernetes');
});

test('private or non-CV profile entries never count as cover-letter evidence', () => {
  const draft = buildCoverLetter(profile, {
    ...item,
    details: { ...item.details, skills: [...item.details.skills, 'DOCKER'] },
  })!;
  expect(draft.evidencedSkills).toEqual(['Node.js']);
  expect(draft.gaps).toHaveLength(2);
  expect(draft.gaps[1]).toMatch(/^Docker:/);
  expect(draft.body).not.toContain('Docker');
  expect(draft.body).not.toContain('Private Lab');
});

test('education wording respects profile status instead of implying completion', () => {
  const draft = buildCoverLetter(
    {
      ...profile,
      education: [
        { id: 'education-1', degree: 'Example Degree', institution: 'Example School', status: 'completed', modules: [] },
        { id: 'education-2', degree: 'Example Masters', status: 'in_progress', modules: [] },
        { id: 'education-3', degree: 'Example Certificate', status: 'expected', modules: [] },
      ],
    },
    item,
  )!;
  expect(draft.body).toContain('Concluí Example Degree (Example School).');
  expect(draft.body).toContain('Encontro-me a frequentar Example Masters.');
  expect(draft.body).not.toContain('Example Certificate');
});
