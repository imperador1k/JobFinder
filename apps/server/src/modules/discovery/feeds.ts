import {
  emptyDetails,
  referenceSchema,
  validJobicyUrl,
  validRemotiveUrl,
  ashby,
  type greenhouse,
  type Details,
} from '@jobfinder/shared';
import { z } from 'zod';
import { extractFacts } from '../facts/extract-facts.ts';
import { locationOf } from '../sources/itjobs/normalize.ts';
import type { Lead } from './boards.ts';

export function titleFacts(title: string): Details | null {
  const facts = extractFacts({ title, description: title });
  if (!facts.roles.length && !facts.technologies.length) return null;
  const specific = facts.roles.filter((r) => r !== 'SOFTWARE_DEVELOPMENT' && r !== 'TECHNICAL_SUPPORT');
  const roles = specific.length ? specific : facts.roles;
  return {
    ...emptyDetails,
    role: roles.length === 1 ? roles[0]! : null,
    skills: facts.technologies.map((v) => v.code),
    seniority: facts.seniority,
  };
}

const timestamp = z.iso.datetime({ offset: true });
const remote = z.object({
  id: z.int().positive(),
  url: z.string(),
  jobTitle: z.string().min(1).max(500),
  pubDate: timestamp,
  jobLevelSlugs: z.array(z.string()).default([]),
  jobTypeSlugs: z.array(z.string()).default([]),
});
export function jobicy(input: unknown): Lead[] {
  const { jobs } = z
    .object({
      success: z.literal(true),
      appliedFilters: z.object({ geo: z.literal('portugal') }),
      jobs: z.array(z.unknown()).max(100),
    })
    .parse(input);
  const leads: Lead[] = [];
  let valid = 0;
  for (const entry of jobs) {
    const row = remote.safeParse(entry);
    if (!row.success) continue;
    const { id, url, jobTitle, pubDate, jobLevelSlugs: levels, jobTypeSlugs: types } = row.data;
    if (!validJobicyUrl(String(id), url)) continue;
    valid++;
    const details = titleFacts(jobTitle);
    if (!details) continue;
    details.model = 'remote';
    // The Portugal filter also returns regional and worldwide listings.
    if (types.length === 1)
      details.workload =
        types[0] === 'full-time' ? 'full_time' : types[0] === 'part-time' ? 'part_time' : 'unknown';
    if (details.seniority === 'UNKNOWN') {
      if (types.includes('internship')) details.seniority = 'INTERNSHIP';
      else if (levels.length === 1)
        details.seniority =
          levels[0] === 'senior'
            ? 'SENIOR'
            : levels[0] === 'entry-level'
              ? 'ENTRY_LEVEL'
              : levels[0] === 'junior'
                ? 'JUNIOR'
                : levels[0] === 'midweight'
                  ? 'MID'
                  : 'UNKNOWN';
    }
    leads.push({ source: 'Jobicy', id: String(id), jobicyUrl: url, details, published: Date.parse(pubDate) });
  }
  if (jobs.length && !valid) throw Error('Invalid remote feed');
  return leads;
}

const remotivePosting = z.object({
  id: z.int().positive(),
  url: z.string().max(500),
  title: z.string().min(1).max(500),
  candidate_required_location: z.string().max(500),
  job_type: z.string().max(100).optional().nullable(),
  publication_date: z.string().max(100).optional().nullable(),
});

export function remotive(input: unknown): Lead[] {
  const { jobs } = z.object({ jobs: z.array(z.unknown()).max(1000) }).parse(input);
  const result: Lead[] = [];
  let valid = 0;
  for (const entry of jobs) {
    const parsed = remotivePosting.safeParse(entry);
    if (!parsed.success) continue;
    valid++;
    const row = parsed.data;
    if (!validRemotiveUrl(String(row.id), row.url)) continue;
    const location = row.candidate_required_location.trim();
    if (!/\b(portugal|worldwide|anywhere|europe|european union|eu)\b/i.test(location)) continue;
    const details = titleFacts(row.title);
    if (!details) continue;
    details.model = 'remote';
    details.portugal = 'yes';
    details.workload =
      row.job_type?.toLowerCase() === 'full_time'
        ? 'full_time'
        : row.job_type?.toLowerCase() === 'part_time'
          ? 'part_time'
          : 'unknown';
    const published = row.publication_date ? Date.parse(row.publication_date) : NaN;
    result.push({
      source: 'Remotive',
      id: String(row.id),
      applicationUrl: row.url,
      details,
      published: Number.isFinite(published) ? published : null,
    });
  }
  if (jobs.length && !valid) throw new Error('Invalid Remotive feed');
  return result;
}

const posting = z.object({
  id: z.int().positive(),
  title: z.string().min(1).max(500),
  location: z.object({ name: z.string() }),
  first_published: timestamp.nullish(),
  metadata: z.array(z.object({ name: z.string(), value: z.unknown() })).nullish(),
});
export function greenhouseJobs(source: (typeof greenhouse)[number], input: unknown): Lead[] {
  const { jobs } = z.object({ jobs: z.array(z.unknown()).max(5000) }).parse(input);
  const result: Lead[] = [];
  let valid = 0;
  for (const entry of jobs) {
    const parsed = posting.safeParse(entry);
    if (!parsed.success) continue;
    valid++;
    const { id, title, location, metadata, first_published } = parsed.data;
    const extra = metadata?.find((m) => m.name === 'Job Posting Location')?.value;
    const places = [location.name, ...(Array.isArray(extra) ? extra : [extra])].filter(
      (s): s is string =>
        typeof s === 'string' && /\b(portugal|lisboa|lisbon|porto|coimbra|braga|santarém|aveiro)\b/i.test(s),
    );
    if (!places.length) continue;
    const details = titleFacts(title);
    if (!details) continue;
    const districts = new Set(
      places.flatMap((s) =>
        Array.from(s.matchAll(/\b(lisboa|lisbon|porto|coimbra|braga|santarém|aveiro)\b/gi), (m) =>
          m[0]!.toUpperCase().replace('LISBON', 'LISBOA').replace('É', 'E'),
        ),
      ),
    );
    if (districts.size === 1) details.district = [...districts][0] as Details['district'];
    const model = location.name.trim().toLowerCase();
    details.model =
      model === 'in-office'
        ? 'on_site'
        : model === 'hybrid'
          ? 'hybrid'
          : /\bremote\b/.test(model)
            ? 'remote'
            : 'unknown';
    result.push({
      ...referenceSchema.parse({ source, id: String(id) }),
      details,
      published: first_published ? Date.parse(first_published) : null,
    });
  }
  if (jobs.length && !valid) throw Error('Invalid job board');
  return result;
}

const ashbyPosting = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(500),
  location: z.string().min(1).max(300),
  secondaryLocations: z.array(z.string().max(300)).max(20).optional().default([]),
  employmentType: z.string().max(100).optional().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullish(),
  jobUrl: z.string().url().optional(),
});
export function ashbyJobs(source: (typeof ashby)[number], input: unknown): Lead[] {
  const { jobs } = z.object({ jobs: z.array(z.unknown()).max(5000) }).parse(input);
  const result: Lead[] = [];
  let valid = 0;
  for (const entry of jobs) {
    const parsed = ashbyPosting.safeParse(entry);
    if (!parsed.success) continue;
    valid++;
    const row = parsed.data;
    const details = titleFacts(row.title);
    if (!details) continue;
    const places = [row.location, ...row.secondaryLocations].join(' ');
    details.model = /\bremote\b/i.test(places)
      ? 'remote'
      : /\bhybrid\b/i.test(places)
        ? 'hybrid'
        : 'unknown';
    details.workload =
      row.employmentType?.toLowerCase().includes('part')
        ? 'part_time'
        : row.employmentType?.toLowerCase().includes('full')
          ? 'full_time'
          : 'unknown';
    const districts = locationOf(row.location);
    if (districts) details.district = districts;
    result.push({
      source,
      id: row.id,
      applicationUrl: row.jobUrl?.startsWith('https://jobs.ashbyhq.com/') ? row.jobUrl : undefined,
      details,
      published: row.publishedAt ? Date.parse(row.publishedAt) : null,
    });
  }
  if (jobs.length && !valid) throw Error('Invalid Ashby board');
  return result;
}
