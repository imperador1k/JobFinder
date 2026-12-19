import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTestApp, ownerHeaders, publicOrigin, type TestApp } from './test-app.ts';

vi.mock('../modules/cv/render.ts', () => ({
  Overflow: class Overflow extends Error {},
  MissingPhoto: class MissingPhoto extends Error {},
  InvalidProfileError: class InvalidProfileError extends Error {},
  loadProfile: vi.fn(),
  readPhoto: vi.fn(),
  renderContentPdf: vi.fn(),
}));

import {
  InvalidProfileError,
  Overflow,
  loadProfile,
  readPhoto,
  renderContentPdf,
} from '../modules/cv/render.ts';
import type { CvContent } from '@jobfinder/shared';

const profile = {
  version: 2,
  personal: {
    fullName: 'Example Person',
    email: 'example@example.org',
    location: 'Lisboa',
    github: 'example',
    linkedin: 'example',
  },
  headlines: [{ id: 'headline-1', title: 'Junior Linux Administrator', tags: ['LINUX'] }],
  summaries: [{ id: 'summary-1', text: 'Example approved summary.', tags: ['LINUX'], aiTextConsent: false }],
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
      technologies: ['Linux', 'DNS'],
      bullets: [{ id: 'bullet-1', text: 'Maintain fictional self-hosted services.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['LINUX', 'DNS'],
    },
  ],
  experience: [],
  education: [{ id: 'education-1', degree: 'BSc in Computer Engineering', modules: [] }],
  languages: [{ id: 'language-1', language: 'Portuguese', level: 'Native', selfAssessment: false }],
};
const headers = { ...ownerHeaders, origin: publicOrigin };
const ref = { source: 'LinkedIn', id: '123' };
let t: TestApp;

beforeEach(async () => {
  vi.clearAllMocks();
  t = await createTestApp();
  await t.app.inject({ method: 'POST', url: '/api/v1/discovery/links', headers, payload: [ref] });
  const save = await t.app.inject({ method: 'PUT', url: '/api/v1/profile', headers, payload: profile });
  expect(save.statusCode).toBe(200);
  vi.mocked(loadProfile).mockResolvedValue(profile as never);
  vi.mocked(readPhoto).mockResolvedValue(undefined);
  vi.mocked(renderContentPdf).mockImplementation(async (_profile, content) => ({
    pdf: Buffer.from('%PDF-preview'),
    content: content as CvContent,
    adjustments: [],
  }));
});
afterEach(() => t.close());

test('prepares a draft preview without archiving and explains selection and gaps', async () => {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref: { ...ref, id: '999' }, photo: false },
  });
  expect(res.statusCode).toBe(404);
  const ok = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref, photo: false, mode: 'local' },
  });
  expect(ok.statusCode).toBe(200);
  const preview = ok.json();
  expect(preview.status).toBe('draft');
  expect(preview.method).toBe('local');
  expect(preview.profileHash).toMatch(/^[a-f0-9]{64}$/);
  expect(Buffer.from(preview.pdfBase64, 'base64').toString()).toBe('%PDF-preview');
  expect(preview.explanation.selectedProjects.length).toBeGreaterThan(0);
  expect(preview.explanation.summary).toMatch(/local/i);
  const inbox = await t.app.inject({ method: 'GET', url: '/api/v1/discovery', headers });
  expect(inbox.json().items[0].versions).toEqual([]);
  expect(renderContentPdf).toHaveBeenCalledOnce();
});

test('per-vacancy edits and approval never mutate the saved profile or older PDFs', async () => {
  const prepare = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref, photo: false },
  });
  const preview = prepare.json();
  const edited: CvContent = { ...preview.content, summary: 'Edited only for this vacancy.' };
  vi.mocked(renderContentPdf).mockResolvedValueOnce({
    pdf: Buffer.from('%PDF-edited'),
    content: edited,
    adjustments: ['Resumo encurtado para caber numa página.'],
  });
  const refreshed = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/preview',
    headers,
    payload: { ref, photo: false, content: edited, explanation: preview.explanation },
  });
  expect(refreshed.statusCode).toBe(200);
  const updated = refreshed.json();
  expect(updated.content.summary).toBe('Edited only for this vacancy.');
  expect(updated.explanation.adjustments).toContain('Resumo encurtado para caber numa página.');
  const stored = await t.app.inject({ method: 'GET', url: '/api/v1/profile', headers });
  expect(stored.json().profile.summaries[0].text).toBe('Example approved summary.');

  const stale = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/approve',
    headers,
    payload: {
      ref,
      photo: false,
      content: updated.content,
      explanation: updated.explanation,
      profileHash: 'stale',
    },
  });
  expect(stale.statusCode).toBe(409);

  vi.mocked(renderContentPdf).mockResolvedValueOnce({
    pdf: Buffer.from('%PDF-edited'),
    content: edited,
    adjustments: [],
  });
  const approved = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/approve',
    headers,
    payload: {
      ref,
      photo: false,
      content: updated.content,
      explanation: updated.explanation,
      profileHash: updated.profileHash,
    },
  });
  expect(approved.statusCode).toBe(200);
  expect(approved.headers['content-type']).toBe('application/pdf');
  const version = JSON.parse(approved.headers['x-cv-version'] as string);
  expect(version).toMatchObject({ status: 'approved', method: 'local', templateVersion: 2, photo: false });
  const inbox = await t.app.inject({ method: 'GET', url: '/api/v1/discovery', headers });
  expect(inbox.json().items[0].versions).toMatchObject([
    { id: version.id, status: 'approved', method: 'local', templateVersion: 2 },
  ]);
  const history = await t.app.inject({ method: 'GET', url: '/api/v1/discovery', headers });
  expect(history.body).not.toContain('Edited only for this vacancy');
  const download = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/download',
    headers,
    payload: { ref, id: version.id },
  });
  expect(download.rawPayload.toString()).toBe('%PDF-edited');
});

test('turns overflow, missing photo and invalid profile into clear 422 errors without secrets', async () => {
  vi.mocked(renderContentPdf).mockRejectedValueOnce(new Overflow());
  const overflow = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref, photo: false },
  });
  expect(overflow.statusCode).toBe(422);
  expect(overflow.json().error.message).toMatch(/ultrapassa|A4/);
  vi.mocked(readPhoto).mockRejectedValueOnce(new (await import('../modules/cv/render.ts')).MissingPhoto());
  const photo = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref, photo: true },
  });
  expect(photo.statusCode).toBe(422);
  expect(photo.json().error.message).toMatch(/fotografia/i);
  vi.mocked(loadProfile).mockRejectedValueOnce(new InvalidProfileError('example@example.org'));
  const invalid = await t.app.inject({
    method: 'POST',
    url: '/api/v1/cv/prepare',
    headers,
    payload: { ref, photo: false },
  });
  expect(invalid.statusCode).toBe(422);
  expect(invalid.body).not.toContain('example@example.org');
  expect(t.logs()).not.toContain('example@example.org');
});
