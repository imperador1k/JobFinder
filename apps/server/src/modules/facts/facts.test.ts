import { describe, expect, test } from 'vitest';
import { canonicalUrl, type JobFacts, jobFactsSchema, type Listing, listingSchema, UNKNOWN_FACTS } from './facts.ts';

const facts: JobFacts = {
  ...UNKNOWN_FACTS,
  roles: ['LINUX_ADMINISTRATION', 'TECHNICAL_SUPPORT'],
  seniority: 'JUNIOR',
  experienceYears: { min: 1, max: 3 },
  technologies: [{ code: 'DOCKER', requirement: 'PREFERRED' }, { code: 'LINUX', requirement: 'REQUIRED' }],
  languages: [{ code: 'ENGLISH', level: 'ADVANCED', requirement: 'REQUIRED' }],
};

const listing: Listing = {
  source: 'itjobs',
  externalId: '500001',
  url: canonicalUrl('500001'),
  locations: ['LISBOA', 'PORTO'],
  countryCode: null,
  workModel: 'hybrid',
  employmentTypes: ['full_time'],
  contracts: ['permanent'],
  salary: { min: 16800, max: 21000, currency: 'EUR', period: 'year', tax: 'gross' },
  publishedAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: null,
  completeness: 'complete',
  facts,
};

const NAME = 'Ondina Vasconcelos';

describe('job facts', () => {
  test('accept fixed values', () => {
    expect(jobFactsSchema.parse(facts)).toEqual(facts);
    expect(jobFactsSchema.parse(UNKNOWN_FACTS)).toEqual(UNKNOWN_FACTS);
  });

  test.each<[string, unknown]>([
    ['an extra field', { ...facts, title: NAME }],
    ['an extra field inside a value', { ...facts, technologies: [{ code: 'LINUX', requirement: 'REQUIRED', note: NAME }] }],
    ['a word instead of a code', { ...facts, roles: [NAME] }],
    ['a code in lower case', { ...facts, roles: ['technical_support'] }],
    ['a code from another list', { ...facts, roles: ['LINUX'] }],
    ['an unknown seniority', { ...facts, seniority: NAME }],
    ['repeated values', { ...facts, roles: ['TECHNICAL_SUPPORT', 'TECHNICAL_SUPPORT'] }],
    ['unsorted values', { ...facts, roles: ['TECHNICAL_SUPPORT', 'LINUX_ADMINISTRATION'] }],
    ['too many years', { ...facts, experienceYears: { min: 31, max: null } }],
    ['a broken range', { ...facts, experienceYears: { min: 3, max: 1 } }],
    ['years as text', { ...facts, experienceYears: { min: '1', max: null } }],
    ['a missing field', { ...facts, adLanguage: undefined }],
    ['text', NAME],
  ])('refuse %s', (_name, value) => {
    expect(jobFactsSchema.safeParse(value).success).toBe(false);
  });
});

describe('a listing to store', () => {
  test('accepts fixed values only', () => {
    expect(listingSchema.parse(listing)).toEqual(listing);
  });

  test.each<[string, Record<string, unknown>]>([
    ['the title', { title: NAME }],
    ['the company', { company: NAME }],
    ['the company id', { companyId: 2043 }],
    ['the description', { description: NAME }],
    ['the original answer', { raw: { body: NAME } }],
    ['an address with the title in it', { url: `${canonicalUrl('500001')}/${NAME}` }],
    ['an id with letters', { externalId: NAME, url: canonicalUrl(NAME) }],
    ['a place by name', { locations: ['Lisboa'] }],
    ['a country that does not exist', { countryCode: 'QQ' }],
    ['a country as a name', { countryCode: 'Portugal' }],
    ['a salary outside the documented range', { salary: { ...listing.salary!, min: 1200 } }],
    ['a salary with a note', { salary: { ...listing.salary!, note: NAME } }],
    ['a salary without amounts', { salary: { ...listing.salary!, min: null, max: null } }],
    ['a date as text', { publishedAt: '2026-12-01' }],
  ])('refuses %s', (_name, changes) => {
    const result = listingSchema.safeParse({ ...listing, ...changes });
    expect(result.success).toBe(false);
    // The reason names the field, never the value.
    expect(JSON.stringify(result.error?.issues)).not.toContain(NAME);
    expect(result.error?.message).not.toContain(NAME);
  });
});
