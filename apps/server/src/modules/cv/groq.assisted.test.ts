import { afterEach, expect, test, vi } from 'vitest';
import { assessVacancy, assistedDraft, clearAiCache, isGroundedRewrite } from './groq.ts';
import { buildCvContent } from './content.ts';
import type { CandidateProfile, CvContent } from '@jobfinder/shared';

const profile: CandidateProfile = {
  version: 2,
  personal: { fullName: 'Example Person', email: 'example@example.org', location: 'Lisboa' },
  headlines: [{ id: 'headline-1', title: 'Junior Linux Administrator', tags: ['LINUX'] }],
  summaries: [
    {
      id: 'summary-1',
      text: 'Example summary about Linux and DNS support.',
      tags: ['LINUX'],
      aiTextConsent: true,
    },
  ],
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
      name: 'Public Homelab',
      category: 'homelab',
      technologies: ['Linux'],
      bullets: [{ id: 'bullet-1', text: 'Maintain fictional self-hosted services with Linux.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: true,
      tags: ['LINUX'],
    },
    {
      id: 'project-private',
      name: 'Private Secret Project',
      category: 'personal_project',
      technologies: ['SQLite'],
      bullets: [{ id: 'bullet-2', text: 'Should never be sent.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'private',
      includeInCv: false,
      aiTextConsent: false,
      tags: ['POSTGRESQL'],
    },
  ],
  experience: [],
  education: [{ id: 'education-1', degree: 'BSc in Computer Engineering', modules: [] }],
  languages: [{ id: 'language-1', language: 'Portuguese', level: 'Native', selfAssessment: false }],
};
const details = { role: 'LINUX_ADMINISTRATION' as const, skills: ['LINUX' as const] };
const base: CvContent = buildCvContent(profile, details, undefined, { method: 'local' }).content;
const valid = JSON.stringify({
  summary: 'Linux and DNS support are part of the example summary.',
  entries: [{ id: 'project-1', bullets: ['Maintain fictional self-hosted services with Linux.'] }],
});

function mockGroq(content: string, status = 200) {
  vi.stubEnv('GROQ_API_KEY', 'gsk_fake_secret');
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ choices: [{ message: { content } }] }, { status }),
  );
  vi.stubGlobal('fetch', request);
  return request;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearAiCache();
});

test('assisted draft sends only approved profile facts and returns a draft', async () => {
  const request = mockGroq(valid);
  const result = await assistedDraft('', profile, details, base);
  expect(result?.content.summary).toBe('Linux and DNS support are part of the example summary.');
  expect(result?.model).toBeTruthy();
  expect(base.summary).toBe('Example summary about Linux and DNS support.');
  const call = request.mock.calls[0]!;
  const body = String(call[1].body);
  expect(body).not.toContain('Private Secret Project');
  expect(body).not.toContain('Should never be sent');
  expect(body).not.toContain('SQLite');
  expect(body).not.toContain('gsk_fake_secret');
  expect(body).toContain('Public Homelab');
  const payload = JSON.parse(body);
  expect(payload.model).toBe('openai/gpt-oss-20b');
  expect(payload.reasoning_effort).toBe('low');
  expect(payload.max_completion_tokens).toBeGreaterThanOrEqual(2048);
  expect(call[1].headers).toMatchObject({ Authorization: 'Bearer gsk_fake_secret' });
});

test('ignores invalid, hallucinated, injected or extra-field responses', async () => {
  const outputs = [
    'invalid',
    JSON.stringify({
      summary: 'Example summary with Kubernetes.',
      entries: [{ id: 'project-1', bullets: ['Maintain Linux.'] }],
    }),
    JSON.stringify({
      summary: 'Example summary improved 99% with Linux.',
      entries: [{ id: 'project-1', bullets: ['Maintain Linux.'] }],
    }),
    JSON.stringify({
      summary: '<b>Linux</b> example summary.',
      entries: [{ id: 'project-1', bullets: ['Maintain Linux.'] }],
    }),
    JSON.stringify({
      summary: 'Linux example summary.',
      entries: [{ id: 'unknown', bullets: ['Maintain Linux.'] }],
    }),
    JSON.stringify({
      summary: 'Linux example summary.',
      entries: [{ id: 'project-1', bullets: ['Maintain Linux.'] }],
      claim: 'invented',
    }),
  ];
  for (const output of outputs) {
    clearAiCache();
    mockGroq(output);
    expect(await assistedDraft('', profile, details, base)).toBeUndefined();
  }
  expect(isGroundedRewrite('Introducing Kubernetes to the example summary.', profile, new Set(['linux']))).toBe(false);
});

test('retries transient failures once, does not retry bad requests and falls back cleanly', async () => {
  mockGroq('', 429);
  const first = await assistedDraft('', profile, details, base);
  expect(first).toBeUndefined();
  expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);

  clearAiCache();
  vi.mocked(fetch).mockClear();
  mockGroq('', 400);
  expect(await assistedDraft('', profile, details, base)).toBeUndefined();
  expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);

  clearAiCache();
  vi.stubEnv('GROQ_API_KEY', '');
  vi.mocked(fetch).mockClear();
  expect(await assistedDraft('missing-folder', profile, details, base)).toBeUndefined();
  expect(vi.mocked(fetch)).not.toHaveBeenCalled();
});

test('caches valid drafts in memory but never caches failures', async () => {
  const request = mockGroq(valid);
  const one = await assistedDraft('', profile, details, base);
  const two = await assistedDraft('', profile, details, base);
  expect(two).toEqual(one);
  expect(request).toHaveBeenCalledTimes(1);
  clearAiCache();
  mockGroq(valid);
  await assistedDraft('', profile, details, base);
  expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
});

test('respects per-field consent and sends nothing without explicit opt-in', async () => {
  const noConsent: CandidateProfile = {
    ...profile,
    summaries: profile.summaries.map((s) => ({ ...s, aiTextConsent: false })),
    projects: profile.projects.map((p) => ({ ...p, aiTextConsent: false })),
  };
  const baseNoConsent = buildCvContent(noConsent, details, undefined, { method: 'local' }).content;
  const request = mockGroq(valid);
  expect(await assistedDraft('', noConsent, details, baseNoConsent)).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
  expect(noConsent.projects.find((p) => p.id === 'project-private')?.aiTextConsent).toBe(false);
});

test('accepts approved multi-word technologies and common sentence starters', async () => {
  expect(isGroundedRewrite('Skilled in Linux support.', profile, new Set(['linux', 'support']))).toBe(true);
  expect(isGroundedRewrite('Acme provides Linux support.', profile, new Set(['linux', 'support']))).toBe(false);
  expect(isGroundedRewrite('Supported Active Directory for Linux.', profile, new Set(['linux']))).toBe(false);

  const extended: CandidateProfile = {
    ...profile,
    summaries: [{ ...profile.summaries[0]!, text: 'Example summary covering Active Directory and Linux.' }],
  };
  const extendedBase = buildCvContent(extended, details, undefined, { method: 'local' }).content;
  mockGroq(
    JSON.stringify({
      summary: 'Supported Active Directory and Linux in the example summary.',
      entries: [{ id: 'project-1', bullets: ['Maintain fictional self-hosted services with Linux.'] }],
    }),
  );
  const ok = await assistedDraft('', extended, details, extendedBase);
  expect(ok?.content.summary).toBe('Supported Active Directory and Linux in the example summary.');
});

test('assesses a vacancy only after explicit use and never includes personal profile fields', async () => {
  mockGroq(
    JSON.stringify({
      verdict: 'good',
      confidence: 'high',
      seniority: 'Junior',
      strengths: ['Linux e troubleshooting demonstrados no homelab'],
      gaps: ['Sem Kubernetes profissional confirmado'],
      questions: ['Quantos dias presenciais são obrigatórios?'],
      explanation: 'A vaga parece adequada ao nível de entrada, mas confirma o horário e a experiência mínima.',
    }),
  );
  const result = await assessVacancy(
    '',
    profile,
    'Junior Linux Administrator in Lisbon. Linux and troubleshooting required. No professional experience required.',
  );
  expect(result?.verdict).toBe('good');
  expect(result?.model).toBeTruthy();
  const call = vi.mocked(fetch).mock.calls[0]!;
  const payload = JSON.parse(String(call[1]!.body));
  const sent = JSON.stringify(payload);
  expect(sent).not.toContain(profile.personal.fullName);
  expect(sent).not.toContain(profile.personal.email);
  expect(sent).not.toContain('Private Secret Project');
  expect(sent).toContain('Linux');
});

test('rejects rewrites that add facts from private or non-consented profile data', async () => {
  const outputs = [
    'Example summary built with SQLite and Linux.',
    'Example summary about Private Secret Project and Linux.',
    'Example summary using PostgreSQL and Linux.',
  ];
  for (const summary of outputs) {
    clearAiCache();
    mockGroq(
      JSON.stringify({
        summary,
        entries: [{ id: 'project-1', bullets: ['Maintain fictional self-hosted services with Linux.'] }],
      }),
    );
    expect(await assistedDraft('', profile, details, base)).toBeUndefined();
  }
});
