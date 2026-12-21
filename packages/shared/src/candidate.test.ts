import { expect, test } from 'vitest';
import {
  PROFILE_VERSION,
  candidateProfileSchema,
  deriveCandidateMatchingEvidence,
  legacyToCandidate,
  normalizeHandle,
  parseProfile,
} from './index.ts';

const legacy = {
  name: 'Example Person',
  location: 'Lisboa',
  email: 'example@example.org',
  github: 'example',
  linkedin: 'example',
  education: 'BSc in Computer Engineering',
  languages: 'Portuguese, English',
  freelance: 'Built fictional websites.',
  headlines: [
    { title: 'General title', summary: 'General summary', tags: [] },
    { title: 'Target title', summary: 'Target summary', tags: [], target: 'LinkedIn:123' },
  ],
  skills: [{ group: 'Systems', text: 'Linux, DNS', tags: ['LINUX'] }],
  projects: [
    {
      name: 'Sample',
      stack: 'TypeScript · SQLite',
      bullets: ['Built a fictional sample.'],
      tags: ['TYPESCRIPT'],
    },
  ],
};

const candidate = {
  version: 2,
  personal: {
    fullName: 'Example Person',
    email: 'example@example.org',
    location: 'Lisboa',
    github: 'example',
    linkedin: 'example',
    portfolio: 'https://example.org/portfolio',
  },
  headlines: [{ id: 'headline-1', title: 'Junior Linux Administrator', tags: ['LINUX'] }],
  summaries: [{ id: 'summary-1', text: 'Example summary.', tags: ['LINUX'], aiTextConsent: false }],
  skills: [
    {
      id: 'skill-1',
      name: 'Linux',
      category: 'Systems',
      projectIds: ['project-1'],
      professionalUse: false,
      includeInCv: true,
      tags: ['LINUX'],
    },
  ],
  projects: [
    {
      id: 'project-1',
      name: 'Homelab',
      category: 'homelab',
      technologies: ['Linux'],
      bullets: [{ id: 'bullet-1', text: 'Maintain fictional services.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['LINUX'],
    },
  ],
  experience: [],
  education: [{ id: 'education-1', degree: 'BSc in Computer Engineering', modules: [] }],
  languages: [{ id: 'language-1', language: 'Portuguese', level: 'Native', selfAssessment: false }],
};

test('accepts strict version 2 profiles and rejects unknown or duplicate data', () => {
  expect(candidateProfileSchema.parse(candidate).version).toBe(PROFILE_VERSION);
  expect(candidateProfileSchema.safeParse({ ...candidate, extra: true }).success).toBe(false);
  expect(
    candidateProfileSchema.safeParse({
      ...candidate,
      projects: [candidate.projects[0], candidate.projects[0]],
    }).success,
  ).toBe(false);
  expect(
    candidateProfileSchema.safeParse({
      ...candidate,
      skills: [{ ...candidate.skills[0], projectIds: ['missing'] }],
    }).success,
  ).toBe(false);
});

test('derives matching evidence without treating project skills as professional experience', () => {
  const parsed = candidateProfileSchema.parse({
    ...candidate,
    skills: [{ ...candidate.skills[0], professionalUse: false, includeInMatching: true, tags: ['LINUX'] }],
  });
  const evidence = deriveCandidateMatchingEvidence(parsed);
  expect(evidence.skills).toContain('LINUX');
  expect(evidence.professionalSkills).not.toContain('LINUX');
  expect(evidence.projectSkills).toContain('LINUX');
});

test('migrates legacy profiles without inventing facts', () => {
  const migrated = legacyToCandidate(legacy as never);
  expect(migrated.personal.github).toBe('example');
  expect(migrated.headlines.map((h) => h.title)).toContain('Target title');
  expect(migrated.projects[0]?.technologies).toEqual(['TypeScript', 'SQLite']);
  expect(migrated.projects[0]?.aiTextConsent).toBe(false);
  expect(migrated.experience[0]?.category).toBe('freelance');
  expect(migrated.skills.map((s) => s.name)).toEqual(['Linux', 'DNS']);
  expect(parseProfile(legacy as never)).toEqual(migrated);
  expect(parseProfile(candidate)).toEqual(candidate);
});

test('normalizes handles and full profile URLs safely', () => {
  expect(normalizeHandle('https://github.com/example/', 'github')).toBe('example');
  expect(normalizeHandle('github.com/example?tab=repos', 'github')).toBe('example');
  expect(normalizeHandle('https://www.linkedin.com/in/example-1/', 'linkedin')).toBe('example-1');
  expect(normalizeHandle('@example', 'github')).toBe('example');
  expect(normalizeHandle('https://example.org/profile', 'github')).toBeUndefined();
  expect(normalizeHandle('', 'linkedin')).toBeUndefined();
});

test('excludes skills disabled for matching from professional evidence', () => {
  const parsed = candidateProfileSchema.parse({
    ...candidate,
    skills: [
      {
        ...candidate.skills[0],
        professionalUse: true,
        includeInMatching: false,
        includeInCv: true,
        tags: ['LINUX'],
      },
    ],
  });
  const evidence = deriveCandidateMatchingEvidence(parsed);
  expect(evidence.skills).not.toContain('LINUX');
  expect(evidence.professionalSkills).not.toContain('LINUX');
});
