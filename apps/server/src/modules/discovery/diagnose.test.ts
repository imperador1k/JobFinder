import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyDetails, emptyProfile, type Details, type Reference } from '@jobfinder/shared';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openDatabase, openDatabaseReadOnly, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { opportunityAnalyses, opportunities } from '../../database/schema.ts';
import { diagnose, formatDiagnosis } from './diagnose.ts';
import { MATCH_VERSION } from './match.ts';

let folder: string;
let db: Database;

const ideal: Details = {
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

function add(ref: Reference, details: Details, analysis?: { status: 'analysed' | 'unavailable'; coverage: number }) {
  const key = `${ref.source}:${ref.id}`;
  db.orm.insert(opportunities).values({
    key,
    details: JSON.stringify(details),
    state: 'new',
    added: 1_000,
  }).run();
  if (analysis)
    db.orm.insert(opportunityAnalyses).values({
      opportunityKey: key,
      source: ref.source,
      status: analysis.status,
      createdAt: 1_000,
      updatedAt: 1_000,
      extractorVersion: 1,
      coverage: analysis.coverage,
    }).run();
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-diagnose-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test('diagnose aggregates recommendations, sources and analysis without private data', () => {
  add({ source: 'Cloudflare', id: '1' }, ideal, { status: 'analysed', coverage: 100 });
  add({ source: 'Cloudflare', id: '2' }, { ...ideal, role: 'DEVOPS', seniority: 'SENIOR' });
  add({ source: 'Devoteam', id: '3' }, { ...ideal, paid: 'unknown', minimumConfirmed: 'unknown', hours: 'unknown' });

  const candidate = emptyProfile();
  candidate.personal.fullName = 'SEGREDO PESSOAL';
  candidate.personal.email = 'segredo@example.org';

  const result = diagnose(db, candidate, 2_000);
  expect(result.matchVersion).toBe(MATCH_VERSION);
  expect(result.candidates).toBe(3);
  expect(result.match.recommended).toBe(1);
  expect(result.match.excluded).toBe(1);
  expect(result.match.good_match).toBe(1);
  expect(result.analysis).toMatchObject({ analysed: 1, missing: 2 });
  expect(result.bySource).toEqual([
    { source: 'Cloudflare', total: 2, best: 1, excluded: 1 },
    { source: 'Devoteam', total: 1, best: 1, excluded: 0 },
  ]);
  expect(result.experience.none).toBe(3);

  const text = JSON.stringify(result) + formatDiagnosis(result);
  expect(text).not.toContain('SEGREDO');
  expect(text).not.toContain('segredo@example.org');
});

test('read-only database rejects writes and does not create directories', () => {
  const path = join(folder, 'jobfinder.db');
  const reader = openDatabaseReadOnly(path);
  try {
    expect(() =>
      reader.orm.insert(opportunities).values({
        key: 'Cloudflare:9',
        details: JSON.stringify(ideal),
        state: 'new',
        added: 1,
      }).run(),
    ).toThrow();
  } finally {
    reader.close();
  }
});
