import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { beforeAll, expect, test } from 'vitest';
import type { CandidateProfile, CvContent } from '@jobfinder/shared';
import { buildCvContent } from './content.ts';
import { renderContentPdf, shrinkContent } from './render.ts';
import { templateHtml } from './template.ts';

function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH;
  const root = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(root)) return undefined;
  for (const name of readdirSync(root).filter((entry) => entry.startsWith('chromium-')).reverse()) {
    for (const sub of ['chrome-win64', 'chrome-win', 'chrome-linux']) {
      const candidate = join(root, name, sub, sub.startsWith('chrome-win') ? 'chrome.exe' : 'chrome');
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}
const browser = findChromium();
beforeAll(() => {
  if (browser) process.env.CHROMIUM_PATH = browser;
});

const profile: CandidateProfile = {
  version: 2,
  personal: {
    fullName: 'Example Person',
    displayName: 'Example Person',
    email: 'example@example.org',
    phone: '+351 900 000 000',
    location: 'Lisboa, Portugal',
    github: 'example',
    linkedin: 'example',
    portfolio: 'https://example.org',
  },
  headlines: [{ id: 'headline-1', title: 'Junior Linux Administrator', tags: ['LINUX'] }],
  summaries: [
    {
      id: 'summary-1',
      text: 'Computer Engineering student with fictional homelab experience in Linux and DNS.',
      tags: ['LINUX'],
      aiTextConsent: false,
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
      name: 'Homelab',
      category: 'homelab',
      technologies: ['Linux', 'DNS'],
      bullets: [{ id: 'bullet-1', text: 'Maintain fictional self-hosted services and investigate DNS issues.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      repo: 'https://example.org/homelab',
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['LINUX', 'DNS'],
    },
  ],
  experience: [],
  education: [{ id: 'education-1', degree: 'BSc in Computer Engineering', institution: 'Example Institute', modules: [] }],
  languages: [{ id: 'language-1', language: 'Portuguese', level: 'Native', selfAssessment: false }],
};
const details = { role: 'LINUX_ADMINISTRATION' as const, skills: ['LINUX' as const] };
const content = buildCvContent(profile, details, undefined, { method: 'local' }).content;

test('template is fixed, offline, escaped and clickable with optional photo', () => {
  const photo = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const withPhoto = templateHtml(profile, content, photo);
  const withoutPhoto = templateHtml(profile, content);
  expect(withPhoto).toContain('class="photo"');
  expect(withPhoto).toContain('data:image/jpeg;base64,');
  expect(withoutPhoto).not.toContain('<img');
  expect(withPhoto).toContain('Content-Security-Policy');
  expect(withPhoto).toContain("default-src 'none'");
  expect(withPhoto).toContain('data:font/woff2;base64,');
  expect(withPhoto).not.toMatch(/<link|<script|@import|url\((?!"?data:)/i);
  expect(withPhoto).toContain('href="mailto:example@example.org"');
  expect(withPhoto).toContain('href="https://github.com/example"');
  expect(withPhoto).toContain('href="https://www.linkedin.com/in/example/"');
  expect(withPhoto).toContain('href="https://example.org/homelab"');
  expect(withPhoto).toContain('href="tel:+351900000000"');
  const injected = templateHtml(profile, { ...content, summary: '<script>alert(1)</script>' });
  expect(injected).not.toContain('<script>alert');
  expect(injected).toContain('&lt;script&gt;');
});

test('shrinks content in the documented deterministic order', () => {
  const big: CvContent = {
    ...content,
    entries: [0, 1, 2, 3].map((index) => ({
      ...content.entries[0]!,
      id: `entry-${index}`,
      title: `Entry ${index}`,
      bullets: ['One', 'Two', 'Three'],
    })),
    skills: [
      content.skills[0]!,
      { id: 'skill-2', label: 'Tools', text: 'Git, Vitest' },
    ],
    languages: [
      { id: 'language-1', name: 'Portuguese', level: 'Native' },
      { id: 'language-2', name: 'English', level: 'B2' },
    ],
  };
  const first = shrinkContent(big);
  expect(first.content.entries).toHaveLength(3);
  expect(first.adjustment).toMatch(/Entry 3/);
  const second = shrinkContent(first.content);
  expect(second.content.entries[2]!.bullets).toHaveLength(2);
  expect(second.adjustment).toMatch(/Entry 2/);
  const shortened = shrinkContent({
    ...big,
    entries: big.entries.slice(0, 3).map((entry) => ({ ...entry, bullets: ['Only'] })),
  });
  expect(shortened.content.skills).toHaveLength(1);
  expect(shortened.adjustment).toMatch(/Tools/);
});

function pdfTextAndLinks(pdf: Buffer): { textOperators: boolean; links: number } {
  const raw = pdf.toString('latin1');
  const links = (raw.match(/\/Subtype\s*\/Link/g) ?? []).length;
  let textOperators = false;
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of raw.matchAll(streamPattern)) {
    const body = Buffer.from(match[1]!, 'latin1');
    let decoded = body;
    try {
      decoded = inflateSync(body);
    } catch {
      // Some streams are not compressed or are images.
    }
    const text = decoded.toString('latin1');
    if (/\bBT\b/.test(text) && /\b(Tj|TJ)\b/.test(text)) {
      textOperators = true;
      break;
    }
  }
  return { textOperators, links };
}

test.skipIf(!browser)('renders searchable, linked, one-page A4 PDFs with and without photo and reduces overflow', async () => {
  const withPhoto = await renderContentPdf(profile, content, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  expect(withPhoto.pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const raw = withPhoto.pdf.toString('latin1');
  expect((raw.match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
  const analyzed = pdfTextAndLinks(withPhoto.pdf);
  expect(analyzed.textOperators).toBe(true);
  expect(analyzed.links).toBeGreaterThanOrEqual(3);

  const withoutPhoto = await renderContentPdf(profile, content);
  expect((withoutPhoto.pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);

  const huge: CvContent = {
    ...content,
    summary: Array.from({ length: 12 }, (_, i) => `Approved sentence number ${i} for layout testing.`).join(' '),
    skills: Array.from({ length: 8 }, (_, i) => ({
      id: `skill-${i}`,
      label: `Group ${i}`,
      text: 'Linux, DNS, PostgreSQL, SQLite, TypeScript, Node.js, React, Docker',
    })),
    entries: Array.from({ length: 7 }, (_, i) => ({
      ...content.entries[0]!,
      id: `entry-${i}`,
      title: `Example Project ${i}`,
      bullets: Array.from({ length: 5 }, (_, b) => `Example bullet ${b} for entry ${i} with enough wording to wrap across lines.`),
    })),
  };
  const fitted = await renderContentPdf(profile, huge);
  expect(fitted.adjustments.length).toBeGreaterThan(0);
  expect(fitted.pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect((fitted.pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
}, 90000);

test('template keeps the photo variant within the same fixed A4 layout', () => {
  const html = templateHtml(profile, content, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  expect(html).toContain('@page { size: 210mm 297mm; margin: 0; }');
  expect(html).toContain('font-size: 8.5pt');
  expect(html).not.toMatch(/<main[^>]*style=/);
});

test('reports missing job requirements as gaps without adding them to the CV', () => {
  const built = buildCvContent(profile, { role: 'NETWORK_ENGINEERING', skills: ['KUBERNETES'] }, undefined, {
    method: 'local',
  });
  expect(built.explanation.gaps.join(' ')).toMatch(/Kubernetes/i);
  expect(JSON.stringify(built.content)).not.toMatch(/KUBERNETES/);
  expect(built.explanation.method).toBe('local');
});
