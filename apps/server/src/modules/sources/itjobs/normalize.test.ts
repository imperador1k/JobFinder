import { describe, expect, test } from 'vitest';
import { type JobFacts, UNKNOWN_FACTS } from '../../facts/facts.ts';
import { itJobsItem } from './fixtures.ts';
import { normalizeItem } from './normalize.ts';

const normalize = (changes: Record<string, unknown> = {}) => normalizeItem(itJobsItem(changes))!;

test('converts a complete item into fixed values', () => {
  const { listing, ignored } = normalize();
  expect(ignored).toEqual([]);
  expect(listing).toEqual({
    source: 'itjobs',
    externalId: '500001',
    url: 'https://www.itjobs.pt/oferta/500001',
    locations: ['LISBOA'],
    countryCode: null,
    workModel: 'hybrid',
    employmentTypes: ['full_time'],
    contracts: ['permanent'],
    salary: { min: 16800, max: 21000, currency: 'EUR', period: 'year', tax: 'gross' },
    publishedAt: new Date('2026-07-06T12:37:20.000Z'),
    updatedAt: new Date('2026-12-01T09:00:00.000Z'),
    completeness: 'complete',
    facts: {
      ...UNKNOWN_FACTS,
      roles: ['LINUX_ADMINISTRATION', 'TECHNICAL_SUPPORT'],
      technologies: [{ code: 'LINUX', requirement: 'MENTIONED' }],
      responsibilities: ['SYSTEM_ADMINISTRATION', 'USER_SUPPORT'],
    },
  });
});

test('needs only an id and a title', () => {
  expect(normalizeItem({ id: '7', title: 'Helpdesk' })).toEqual({
    ignored: [],
    listing: {
      source: 'itjobs',
      externalId: '7',
      url: 'https://www.itjobs.pt/oferta/7',
      locations: [],
      countryCode: null,
      workModel: 'unknown',
      employmentTypes: [],
      contracts: [],
      salary: null,
      publishedAt: null,
      updatedAt: null,
      completeness: 'incomplete',
      facts: { ...UNKNOWN_FACTS, roles: ['TECHNICAL_SUPPORT'] },
    },
  });
});

test.each([null, 'text', [], {}, { title: 'No id' }, { id: 5 }, { id: 5, title: ' ' }, { id: 5, title: '<p></p>' }, { id: 0, title: 'x' }, { id: '../1', title: 'x' }, { id: 'Ondina', title: 'x' }])(
  'rejects %j',
  (input) => {
    expect(normalizeItem(input)).toBeNull();
  },
);

test.each([null, '', ' '])('treats %j as missing, not as a mistake', (empty) => {
  const names = ['company', 'body', 'salaryMin', 'salaryMax', 'types', 'contracts', 'locations', 'country', 'workModel', 'publishedAt', 'updatedAt', 'slug'];
  const { listing, ignored } = normalize(Object.fromEntries(names.map((name) => [name, empty])));
  expect(ignored).toEqual([]);
  expect(listing).toMatchObject({ completeness: 'incomplete', salary: null, locations: [], workModel: 'unknown', publishedAt: null });
});

test('keeps the vacancy and reports the names of the fields it could not understand', () => {
  const { listing, ignored } = normalize({
    body: 42,
    types: 'Full Time',
    contracts: [{ id: 99, name: 'New kind' }, { id: 1, name: 'Contrato a termo' }],
    locations: [{ id: 99, name: 'Casa da Ondina' }, { id: 18, name: 'Porto' }],
    country: 'Portugal',
    workModel: 7,
    publishedAt: 'yesterday',
  });
  expect(ignored).toEqual(['body', 'contracts', 'country', 'locations', 'publishedAt', 'types', 'workModel']);
  expect(listing).toMatchObject({
    completeness: 'incomplete',
    contracts: ['fixed_term'],
    locations: ['PORTO'],
    workModel: 'unknown',
    publishedAt: null,
  });
});

test.each([
  ['Lisboa', 'LISBOA'],
  [' SETÚBAL ', 'SETUBAL'],
  ['Viana do Castelo', 'VIANA_DO_CASTELO'],
  ['Açores', 'ACORES'],
  ['International', 'INTERNATIONAL'],
])('reads the place %j as %s', (name, code) => {
  expect(normalize({ locations: [{ id: 1, name }] }).listing.locations).toEqual([code]);
});

test('a failed extraction gives UNKNOWN facts and says so, without the text', () => {
  const { listing, ignored } = normalizeItem(itJobsItem(), () => {
    throw new Error('Técnico de Suporte Linux');
  })!;
  expect(listing.facts).toEqual(UNKNOWN_FACTS);
  expect(ignored).toEqual(['facts']);
});

describe('salary', () => {
  const yearly = { currency: 'EUR', period: 'year', tax: 'gross' };

  test.each([
    ['both amounts', { salaryMin: 16800, salaryMax: 21000 }, { min: 16800, max: 21000 }],
    ['amounts as text', { salaryMin: '16800', salaryMax: '21000' }, { min: 16800, max: 21000 }],
    ['only a minimum', { salaryMin: 16800, salaryMax: 0 }, { min: 16800, max: null }],
    ['the other documented names', { salaryMin: undefined, salaryMax: undefined, salary_min: 16800, salary_max: 21000 }, { min: 16800, max: 21000 }],
  ])('keeps %s as a yearly gross amount', (_name, changes, amounts) => {
    const { listing, ignored } = normalize(changes);
    expect(listing.salary).toEqual({ ...yearly, ...amounts });
    expect(ignored).toEqual([]);
  });

  test.each([
    ['zero', { salaryMin: 0, salaryMax: 0 }],
    ['zero as text', { salaryMin: '0', salaryMax: '' }],
    ['absent amounts', { salaryMin: undefined, salaryMax: undefined }],
    ['only the old wage field', { salaryMin: undefined, salaryMax: undefined, wage: 16800 }],
  ])('invents nothing from %s', (_name, changes) => {
    const { listing, ignored } = normalize(changes);
    expect(listing.salary).toBeNull();
    expect(ignored).toEqual([]);
  });

  test.each([
    ['an amount that looks monthly', { salaryMin: 1200, salaryMax: 1500 }],
    ['a monthly minimum with a yearly maximum', { salaryMin: 1200, salaryMax: 21000 }],
    ['an impossible amount', { salaryMin: 16800, salaryMax: 2_000_000 }],
    ['a maximum below the minimum', { salaryMin: 21000, salaryMax: 16800 }],
  ])('does not guess the meaning of %s', (_name, changes) => {
    const { listing, ignored } = normalize(changes);
    expect(listing.salary).toBeNull();
    expect(ignored).toEqual(['salary']);
  });
});

describe('values that the API fills in by itself', () => {
  test.each([
    [0, 'unknown'],
    ['0', 'unknown'],
    [undefined, 'unknown'],
    [1, 'remote'],
    ['2', 'hybrid'],
  ])('work model %j is %s', (workModel, expected) => {
    expect(normalize({ workModel }).listing.workModel).toBe(expected);
  });

  test.each([
    ['PT', null],
    ['pt', null],
    ['ES', 'ES'],
  ])('country %s is %s', (country, expected) => {
    expect(normalize({ country }).listing.countryCode).toBe(expected);
  });
});

test('the title, the company and the text leave only through fixed values', () => {
  const { listing } = normalize({
    title: 'Técnico de Suporte Linux — fala com Ondina Vasconcelos',
    body: '<p>Envia o CV à Brízida Quaresma (brizida@example.com, 912 345 678).</p>',
    ref: 'Ondina Vasconcelos',
    slug: 'tecnico-ondina-vasconcelos',
    company: { id: 77, name: 'Teodolinda Marçal Unipessoal', email: 'teodolinda@example.com' },
    companyId: 77,
    recruiter: 'Ondina Vasconcelos',
  });
  expect(JSON.stringify(listing)).not.toMatch(/Ondina|Vasconcelos|Brízida|Quaresma|Teodolinda|Marçal|example|912|ref|slug|company|77/i);
  expect(listing.facts.roles).toEqual(['LINUX_ADMINISTRATION', 'TECHNICAL_SUPPORT']);
});

describe('values that the strict schema would refuse cost one field or one listing, never the import', () => {
  test.each(['XX', 'ZZ', 'EU', 'UN', 'QO', 'Portugal', 'P1'])('an unknown country %j counts as not stated', (country) => {
    const { listing, ignored } = normalize({ country });
    expect(listing.countryCode).toBeNull();
    expect(ignored).toEqual(['country']);
  });

  test('a country in lower case or with spaces is understood', () => {
    expect(normalize({ country: ' es ' }).listing.countryCode).toBe('ES');
  });

  test('an id longer than 15 digits is not usable', () => {
    expect(normalizeItem(itJobsItem({ id: 1234567890123456 }))).toBeNull();
    expect(normalizeItem(itJobsItem({ id: 123456789012345 }))?.listing.externalId).toBe('123456789012345');
  });

  test.each<[string, unknown]>([
    ['a name as a role', { ...UNKNOWN_FACTS, roles: ['Ondina Vasconcelos'] }],
    ['an extra field', { ...UNKNOWN_FACTS, recruiter: 'Ondina Vasconcelos' }],
    ['nothing', undefined],
  ])('an extractor that returns %s gives UNKNOWN facts', (_name, output) => {
    const result = normalizeItem(itJobsItem(), () => output as JobFacts)!;
    expect(result.listing.facts).toEqual(UNKNOWN_FACTS);
    expect(result.ignored).toEqual(['facts']);
    expect(JSON.stringify(result)).not.toContain('Ondina');
  });
});
