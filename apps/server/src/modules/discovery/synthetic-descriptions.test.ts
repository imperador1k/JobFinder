import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyDetails, type Details } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, writeTransaction, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunities } from '../../database/schema.ts';
import { processAnalysisBatch } from './analysis-queue.ts';
import { greenhouseJobs, titleFacts } from './feeds.ts';
import { inbox, insert } from './store.ts';

const baseDetails: Details = {
  ...emptyDetails,
  role: 'LINUX_ADMINISTRATION',
  seniority: 'JUNIOR',
  model: 'hybrid',
  district: 'LISBOA',
  contract: 'permanent',
  paid: 'yes',
  minimumConfirmed: 'yes',
};

let folder: string;
let db: Database;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-synthetic-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

function addLead(lead: Parameters<typeof insert>[1][number]) {
  writeTransaction(db, () => insert(db, [lead], 1_000));
}

function storedOpportunity(key: string) {
  return db.orm.select().from(opportunities).where(eq(opportunities.key, key)).get()!;
}

test('a synthetic Greenhouse description fills controlled facts and supports a junior match without storing text', async () => {
  const [lead] = greenhouseJobs('Cloudflare', {
    jobs: [{
      id: 501,
      title: 'Junior Linux Support Engineer',
      location: { name: 'Hybrid' },
      metadata: [{ name: 'Job Posting Location', value: ['Lisbon, Portugal'] }],
      first_published: '2026-10-05T10:00:00Z',
    }],
  });
  expect(lead?.details).toMatchObject({
    role: 'LINUX_ADMINISTRATION',
    seniority: 'JUNIOR',
    model: 'hybrid',
    district: 'LISBOA',
  });
  addLead(lead!);
  const description = [
    '<h2>About the team</h2>',
    '<p>Fictional support team helping regional schools. Write to hidden@example.org for questions.</p>',
    '<h2>Requisitos</h2>',
    '<ul>',
    '<li>Não é necessária experiência prévia; recém-licenciados são bem-vindos.</li>',
    '<li>Conhecimentos de Linux, Docker e Git.</li>',
    '<li>Noções de redes, DNS e TCP/IP.</li>',
    '</ul>',
    '<h2>O que oferecemos</h2>',
    '<p>Regime híbrido em Lisboa, com horário fixo e formação contínua.</p>',
    '<p>A equipa trabalha com sistemas Linux, contentores Docker e pipelines de integração contínua.</p>',
  ].join('\n');
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    expect(String(input)).toBe('https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs/501');
    return Response.json({ id: 501, content: description });
  });

  const result = await processAnalysisBatch(db, () => 5_000, new AbortController().signal, 1);
  expect(result).toMatchObject({ processed: 1, analysed: 1, failed: 0, remaining: 0 });

  const row = storedOpportunity('Cloudflare:501');
  const serialized = JSON.stringify(row);
  expect(serialized).not.toContain('hidden@example.org');
  expect(serialized).not.toContain('Fictional');
  expect(serialized).not.toContain('schools');

  const item = inbox(db, undefined, 5_100).items[0]!;
  expect(item.details.skills).toEqual(expect.arrayContaining(['LINUX', 'DOCKER', 'GIT']));
  expect(item.details.experienceRequirements).toEqual([
    expect.objectContaining({ requirement: 'OPTIONAL', min: 0 }),
  ]);
  expect(item.details.yearsRequired).toBeNull();
  expect(item.match).toMatchObject({ eligibility: 'eligible', status: 'good_match' });
  expect(item.match.score).toBeGreaterThanOrEqual(65);
  expect(item.match.exclusions).toEqual([]);
});

test('a synthetic SmartRecruiters description with mandatory five years is excluded by hard experience incompatibility', async () => {
  const lead = { source: 'BoschGroup' as const, id: '701', details: baseDetails, published: null };
  addLead(lead);
  const description = [
    '<h2>Sobre a função</h2>',
    '<p>Equipa fictícia de operações que mantém serviços internos disponíveis para várias escolas da região.</p>',
    '<h2>Requisitos</h2>',
    '<ul>',
    '<li>Experiência mínima de 5 anos em funções de DevOps é obrigatória.</li>',
    '<li>Docker e Kubernetes.</li>',
    '<li>Git.</li>',
    '</ul>',
    '<p>Oferecemos formação contínua e um ambiente colaborativo com acompanhamento regular.</p>',
  ].join('\n');
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    expect(String(input)).toBe(
      'https://api.smartrecruiters.com/v1/companies/BoschGroup/postings/701',
    );
    return Response.json({
      id: '701',
      jobAd: {
        sections: {
          qualifications: { text: description },
          jobDescription: { text: '' },
          additionalInformation: { text: '' },
        },
      },
    });
  });

  expect(await processAnalysisBatch(db, () => 5_000, new AbortController().signal, 1)).toMatchObject({
    processed: 1,
    failed: 0,
  });
  const row = storedOpportunity('BoschGroup:701');
  expect(JSON.stringify(row)).not.toContain('fictícia');
  const item = inbox(db, undefined, 5_100).items[0]!;
  expect(item.details.skills).toEqual(expect.arrayContaining(['DOCKER', 'KUBERNETES']));
  expect(item.details.yearsRequired).toBe(5);
  expect(item.match).toMatchObject({ status: 'excluded', eligibility: 'excluded', score: null });
  expect(item.match.exclusions).toContain('Exige quatro ou mais anos de experiência profissional');
});

test('a synthetic description without experience facts keeps mandatory experience unknown and blocks confirmation', async () => {
  const lead = { source: 'Cloudflare' as const, id: '502', details: baseDetails, published: null };
  addLead(lead);
  const description = [
    '<h2>About the role</h2>',
    '<p>A fictional team maintains Linux servers and internal services for regional offices.</p>',
    '<h2>Requirements</h2>',
    '<ul>',
    '<li>Knowledge of Linux, Docker and Git.</li>',
    '<li>Networking fundamentals.</li>',
    '</ul>',
    '<h2>What we offer</h2>',
    '<p>Hybrid work in Lisbon with a training budget and a supportive team.</p>',
  ].join('\n');
  vi.stubGlobal('fetch', async () => Response.json({ id: 502, content: description }));

  await processAnalysisBatch(db, () => 5_000, new AbortController().signal, 1);
  const item = inbox(db, undefined, 5_100).items[0]!;
  expect(item.details.yearsRequired).toBeNull();
  expect(item.details.experienceRequirements).toEqual([]);
  expect(item.match).toMatchObject({ status: 'review_required', eligibility: 'unknown' });
  expect(item.match.score).not.toBeNull();
  expect(item.match.questions).toContain('Confirmar experiência mínima');
});

test('preferred-only years in a synthetic description never become a mandatory requirement', async () => {
  const lead = { source: 'Cloudflare' as const, id: '503', details: baseDetails, published: null };
  addLead(lead);
  const description = [
    '<h2>About the team</h2>',
    '<p>A fictional team builds internal tools for schools and maintains Linux servers.</p>',
    '<h2>Nice to have</h2>',
    '<ul>',
    '<li>Nice to have: 3 years of experience with Linux.</li>',
    '<li>Docker and Git.</li>',
    '</ul>',
    '<h2>What we offer</h2>',
    '<p>Hybrid work in Lisbon and a training budget. We support your first professional steps.</p>',
  ].join('\n');
  vi.stubGlobal('fetch', async () => Response.json({ id: 503, content: description }));

  await processAnalysisBatch(db, () => 5_000, new AbortController().signal, 1);
  const item = inbox(db, undefined, 5_100).items[0]!;
  expect(item.details.yearsRequired).toBeNull();
  expect(item.details.experienceRequirements).toEqual([
    expect.objectContaining({ requirement: 'PREFERRED', min: 3 }),
  ]);
  expect(item.match).toMatchObject({ eligibility: 'eligible', status: 'good_match' });
  expect(item.match.exclusions).toEqual([]);
});

test('title-based role and seniority facts still combine with description hints for a SmartRecruiters-style lead', () => {
  const facts = titleFacts('Junior DevOps Engineer');
  expect(facts).toMatchObject({ role: 'DEVOPS', seniority: 'JUNIOR' });
  expect({ ...facts, model: 'hybrid', district: 'LISBOA' }).toMatchObject({
    role: 'DEVOPS',
    seniority: 'JUNIOR',
    model: 'hybrid',
    district: 'LISBOA',
  });
});
