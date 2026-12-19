import { expect, test } from 'vitest';
import type { CandidateProfile } from '@jobfinder/shared';
import { buildCvContent, profileEvidence } from './content.ts';

const profile: CandidateProfile = {
  version: 2,
  personal: { fullName: 'Example Person', email: 'example@example.org', location: 'Lisboa' },
  headlines: [{ id: 'headline-1', title: 'Junior Developer', tags: [] }],
  summaries: [{ id: 'summary-1', text: 'Fictional experience with MongoDB and SQLite.', tags: [], aiTextConsent: false }],
  skills: [
    {
      id: 'skill-1',
      name: 'Linux',
      category: 'Systems',
      projectIds: [],
      professionalUse: false,
      includeInCv: true,
      tags: ['LINUX'],
    },
    {
      id: 'skill-2',
      name: 'Active Directory',
      category: 'Identity',
      projectIds: [],
      professionalUse: false,
      includeInCv: true,
      tags: ['ACTIVE_DIRECTORY'],
    },
  ],
  projects: [
    {
      id: 'project-1',
      name: 'Fictional Lab',
      category: 'homelab',
      technologies: ['Go', 'C++', '.NET'],
      bullets: [{ id: 'bullet-1', text: 'Maintain services written in Go, C++ and .NET.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['GO', 'CPP', 'DOTNET', 'LINUX'],
    },
  ],
  experience: [],
  education: [],
  languages: [],
};

test('profile evidence uses boundaries so short codes do not match unrelated words', () => {
  expect(profileEvidence(profile, 'GO')).toBe(true);
  expect(profileEvidence(profile, 'MONGODB')).toBe(true);
  expect(profileEvidence(profile, 'SQL')).toBe(false); // SQLite is not SQL by itself
  expect(profileEvidence(profile, 'LINUX')).toBe(true);
  expect(profileEvidence(profile, 'ACTIVE_DIRECTORY')).toBe(true);
  expect(profileEvidence(profile, 'CPP')).toBe(true);
  expect(profileEvidence(profile, 'DOTNET')).toBe(true);
  expect(profileEvidence(profile, 'KUBERNETES')).toBe(false);
});

test('reports Go as a gap when only MongoDB is evidenced and humanises role notes', () => {
  const built = buildCvContent(
    { ...profile, projects: [] },
    { role: 'LINUX_ADMINISTRATION', skills: ['GO'] },
    undefined,
    { method: 'local' },
  );
  expect(built.explanation.gaps).toHaveLength(1);
  expect(built.explanation.gaps[0]).toMatch(/^Go:/);
  expect(built.explanation.gaps.join(' ')).not.toMatch(/MongoDB/i);
  expect(built.explanation.notes.join(' ')).toContain('Função Linux administration');
  expect(built.explanation.notes.join(' ')).not.toContain('LINUX_ADMINISTRATION');
  expect(JSON.stringify(built.content)).not.toMatch(/KUBERNETES|"GO"/);

  const itNote = buildCvContent(profile, { role: 'IT_OPERATIONS', skills: [] }, undefined, { method: 'local' });
  expect(itNote.explanation.notes.join(' ')).toContain('Função IT operations');
  expect(itNote.explanation.notes.join(' ')).not.toContain('IT_OPERATIONS');
});
