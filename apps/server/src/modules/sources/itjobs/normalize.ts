// The boundary of ITJobs data. An item arrives with text written by people, which may name other people.
// Only fixed values leave this module: the text is read here, in memory, and dropped.
import { z } from 'zod';
import { completenessOf, extractFacts, simplify } from '../../facts/extract-facts.ts';
import {
  canonicalUrl, EXTERNAL_ID, isCountryCode, type JobFacts, jobFactsSchema, type Listing, listingSchema, SALARY_RANGE, type Salary,
  UNKNOWN_FACTS,
} from '../../facts/facts.ts';
import type { Contract, EmploymentType, Location, WorkModel } from '../../facts/taxonomy.ts';
import { htmlToText } from '../html-to-text.ts';
import { parseLisbonTime } from '../lisbon-time.ts';

// Meaning of the numbers: https://www.itjobs.pt/api/docs/job#job-appendix
const EMPLOYMENT_TYPES = new Map<number, EmploymentType>([
  [1, 'full_time'],
  [2, 'part_time'],
]);
const CONTRACTS = new Map<number, Contract>([
  [1, 'fixed_term'],
  [2, 'permanent'],
  [3, 'professional_internship'],
  [4, 'services'],
  [5, 'academic_internship'],
]);
/** 0 is "on-site", but also what the API fills in when the employer says nothing. So it proves nothing. */
const WORK_MODELS = new Map<number, WorkModel>([
  [0, 'unknown'],
  [1, 'remote'],
  [2, 'hybrid'],
]);
/** Also filled in by the API when the employer says nothing. */
const DEFAULT_COUNTRY = 'PT';

/**
 * Places are read by name, because the documentation shows only some of their ids. The names are those
 * of the districts and regions, written as `simplify` writes them.
 */
export const LOCATION_NAMES = new Map<string, Location>([
  ['acores', 'ACORES'], ['aveiro', 'AVEIRO'], ['beja', 'BEJA'], ['braga', 'BRAGA'], ['braganca', 'BRAGANCA'],
  ['castelo branco', 'CASTELO_BRANCO'], ['coimbra', 'COIMBRA'], ['evora', 'EVORA'], ['faro', 'FARO'],
  ['guarda', 'GUARDA'], ['international', 'INTERNATIONAL'], ['internacional', 'INTERNATIONAL'], ['leiria', 'LEIRIA'],
  ['lisboa', 'LISBOA'], ['madeira', 'MADEIRA'], ['portalegre', 'PORTALEGRE'], ['porto', 'PORTO'],
  ['santarem', 'SANTAREM'], ['setubal', 'SETUBAL'], ['viana do castelo', 'VIANA_DO_CASTELO'],
  ['vila real', 'VILA_REAL'], ['viseu', 'VISEU'],
]);

export function locationOf(name: string): Location | undefined {
  return LOCATION_NAMES.get(simplify(name).trim());
}

// The API mixes numbers and text: "id":14 in one place, "id":"14" in another.
const wholeNumber = z.union([z.int(), z.string().trim().regex(/^\d{1,15}$/).transform(Number)]);
const positive = wholeNumber.refine((value) => value > 0);
const named = z.array(z.object({ id: positive, name: z.string() }));
// Any other field of the item is never read.
const listingId = positive.transform(String).pipe(z.string().regex(EXTERNAL_ID));
const item = z.looseObject({ id: listingId, title: z.string() });

/** Pagination and storage must agree even when the API sends a zero-padded number. */
export function readListingId(input: unknown): string | null {
  if (typeof input !== 'object' || input === null || !('id' in input)) return null;
  return listingId.safeParse(input.id).data ?? null;
}

export interface NormalizedItem {
  listing: Listing;
  /** Names of fields that had a value which could not be understood. They count as not stated. */
  ignored: string[];
}

export type Extractor = typeof extractFacts;

/** Returns null when the item has no usable id or title. Nothing else is worth losing a vacancy for. */
export function normalizeItem(input: unknown, extract: Extractor = extractFacts): NormalizedItem | null {
  const parsed = item.safeParse(input);
  if (!parsed.success) return null;
  const { id: externalId, ...fields } = parsed.data;
  const title = htmlToText(parsed.data.title);
  if (title === '') return null;
  const ignored: string[] = [];

  function read<T>(name: string, schema: z.ZodType<T>, value: unknown = fields[name]): T | null {
    if (isMissing(value)) return null;
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    ignored.push(name);
    return null;
  }
  function readCodes<T extends string>(name: string, meanings: Map<number, T>): T[] {
    const values = (read(name, named) ?? []).map((entry) => meanings.get(entry.id));
    if (values.includes(undefined)) ignored.push(name);
    return sorted(values.filter((value) => value !== undefined));
  }
  function readLocations(): Location[] {
    const codes = (read('locations', named) ?? []).map(({ name }) => locationOf(name));
    if (codes.includes(undefined)) ignored.push('locations');
    return sorted(codes.filter((code) => code !== undefined));
  }

  const description = read('body', z.string().transform(htmlToText)) ?? '';
  const country = read('country', z.string().trim().toUpperCase().refine(isCountryCode));
  const model = read('workModel', wholeNumber.refine((value) => WORK_MODELS.has(value)), fields.workModel ?? fields.work_model);
  const readTime = (name: string) => read(name, z.string().transform(parseLisbonTime).refine((value) => value !== null));

  let facts: JobFacts = UNKNOWN_FACTS;
  try {
    const extracted = jobFactsSchema.safeParse(extract({ title, description }));
    if (extracted.success) facts = extracted.data;
    else ignored.push('facts');
  } catch {
    // The error is not logged: it could quote the text.
    ignored.push('facts');
  }

  const listing: Listing = {
    source: 'itjobs',
    externalId,
    url: canonicalUrl(externalId),
    locations: readLocations(),
    countryCode: country === DEFAULT_COUNTRY ? null : country,
    workModel: (model === null ? undefined : WORK_MODELS.get(model)) ?? 'unknown',
    employmentTypes: readCodes('types', EMPLOYMENT_TYPES),
    contracts: readCodes('contracts', CONTRACTS),
    salary: readSalary(),
    publishedAt: readTime('publishedAt'),
    updatedAt: readTime('updatedAt'),
    completeness: completenessOf(description),
    facts,
  };
  // Everything above should already fit. If something does not, this listing is lost, not the whole import.
  return listingSchema.safeParse(listing).success ? { listing, ignored: sorted(ignored) } : null;

  /** The documentation uses both names for each amount, and defines them as annual gross euros. */
  function readSalary(): Salary | null {
    const min = read('salaryMin', wholeNumber, fields.salaryMin ?? fields.salary_min) || null;
    const max = read('salaryMax', wholeNumber, fields.salaryMax ?? fields.salary_max) || null;
    if (min === null && max === null) return null;

    // Another amount may be monthly, so it is not used.
    const plausible = [min, max].every((value) => value === null || (value >= SALARY_RANGE.min && value <= SALARY_RANGE.max));
    if (!plausible || (min !== null && max !== null && max < min)) {
      ignored.push('salary');
      return null;
    }
    return { min, max, currency: 'EUR', period: 'year', tax: 'gross' };
  }
}

function sorted<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort();
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}
