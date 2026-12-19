import { z } from 'zod';
import {
  AD_LANGUAGES, CERTIFICATIONS, COMPLETENESS, CONTRACTS, CURRENCIES, EDUCATION_LEVELS, EMPLOYMENT_TYPES,
  EXPERIENCE_AREAS, EXPERIENCE_REQUIREMENT_LEVELS, LANGUAGE_LEVELS, LANGUAGES, LOCATIONS, REQUIREMENTS,
  RESPONSIBILITIES, ROLES, SALARY_PERIODS, SALARY_TAXES, SENIORITIES, SOURCES, TECHNOLOGIES, WORK_MODELS,
  WORK_MODELS_IN_TEXT, WORK_REQUIREMENTS,
} from './taxonomy.ts';

/** Changes whenever the extraction changes, so that older facts can be told apart. */
export const FACTS_VERSION = 2;

export const MAX_EXPERIENCE_YEARS = 30;
export const SALARY_RANGE = { min: 5_000, max: 1_000_000 } as const;

// One order and no repetitions, so that equal facts are always stored identically.
const ordered = <T extends z.ZodType>(item: T, key: (value: z.infer<T>) => string) =>
  z.array(item).refine(
    (values) => values.every((value, index) => index === 0 || key(values[index - 1]!) < key(value)),
    'Values must be sorted and unique',
  );
const codes = <const T extends readonly [string, ...string[]]>(values: T) => ordered(z.enum(values), (code) => code);
const mentions = <const T extends readonly [string, ...string[]]>(values: T) =>
  ordered(z.strictObject({ code: z.enum(values), requirement: z.enum(REQUIREMENTS) }), ({ code }) => code);

const years = z.int().min(0).max(MAX_EXPERIENCE_YEARS);

/** What the text of a job says, in fixed values only. Empty and UNKNOWN mean "not found", never "not asked". */
export const jobFactsSchema = z.strictObject({
  roles: codes(ROLES),
  seniority: z.enum(SENIORITIES),
  experienceRequirements: ordered(
    z.strictObject({
      area: z.enum(EXPERIENCE_AREAS),
      min: years,
      max: years.nullable(),
      requirement: z.enum(EXPERIENCE_REQUIREMENT_LEVELS),
    }).refine(({ min, max }) => max === null || max >= min, 'The maximum is below the minimum'),
    ({ area, min, max, requirement }) => `${area}:${String(min).padStart(2, '0')}:${max ?? 'x'}:${requirement}`,
  ),
  experienceYears: z
    .strictObject({ min: years, max: years.nullable() })
    .refine(({ min, max }) => max === null || max >= min, 'The maximum is below the minimum')
    .nullable(),
  education: mentions(EDUCATION_LEVELS),
  technologies: mentions(TECHNOLOGIES),
  certifications: mentions(CERTIFICATIONS),
  languages: ordered(
    z.strictObject({ code: z.enum(LANGUAGES), level: z.enum(LANGUAGE_LEVELS), requirement: z.enum(REQUIREMENTS) }),
    ({ code }) => code,
  ),
  responsibilities: codes(RESPONSIBILITIES),
  workRequirements: codes(WORK_REQUIREMENTS),
  workModelsInText: codes(WORK_MODELS_IN_TEXT),
  adLanguage: z.enum(AD_LANGUAGES),
});
export type JobFacts = z.infer<typeof jobFactsSchema>;

export const UNKNOWN_FACTS: JobFacts = Object.freeze({
  roles: [],
  seniority: 'UNKNOWN',
  experienceRequirements: [],
  experienceYears: null,
  education: [],
  technologies: [],
  certifications: [],
  languages: [],
  responsibilities: [],
  workRequirements: [],
  workModelsInText: [],
  adLanguage: 'UNKNOWN',
});

const amount = z.int().min(SALARY_RANGE.min).max(SALARY_RANGE.max);
const regions = new Intl.DisplayNames(['en'], { type: 'region' });

/** Codes with a name that are not countries: groupings, and those that ISO 3166 leaves to users. */
const NOT_COUNTRIES = /^(?:AA|EU|EZ|UN|Q[M-Z]|X[A-Z]|ZZ)$/;

export function isCountryCode(code: string): boolean {
  try {
    return /^[A-Z]{2}$/.test(code) && !NOT_COUNTRIES.test(code) && regions.of(code) !== code;
  } catch {
    return false;
  }
}

/** ITJobs ids are whole numbers. 15 digits keep them exact in JavaScript. */
export const EXTERNAL_ID = /^[1-9]\d{0,14}$/;

export function canonicalUrl(externalId: string): string {
  return `https://www.itjobs.pt/oferta/${externalId}`;
}

/**
 * Everything that may be stored about one listing. Any other field, or any value outside the lists,
 * is refused: this is the boundary that keeps text from the source out of the database.
 */
export const listingSchema = z
  .strictObject({
    source: z.enum(SOURCES),
    externalId: z.string().regex(EXTERNAL_ID),
    url: z.string(),
    locations: codes(LOCATIONS),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .refine(isCountryCode, 'Not a country code')
      .nullable(),
    workModel: z.enum(WORK_MODELS),
    employmentTypes: codes(EMPLOYMENT_TYPES),
    contracts: codes(CONTRACTS),
    salary: z
      .strictObject({
        min: amount.nullable(),
        max: amount.nullable(),
        currency: z.enum(CURRENCIES),
        period: z.enum(SALARY_PERIODS),
        tax: z.enum(SALARY_TAXES).nullable(),
      })
      .refine(({ min, max }) => (min !== null || max !== null) && (min === null || max === null || max >= min))
      .nullable(),
    publishedAt: z.date().nullable(),
    updatedAt: z.date().nullable(),
    completeness: z.enum(COMPLETENESS),
    facts: jobFactsSchema,
  })
  .refine(({ url, externalId }) => url === canonicalUrl(externalId), 'The address must be built from the id alone');
export type Listing = z.infer<typeof listingSchema>;
export type Salary = NonNullable<Listing['salary']>;
