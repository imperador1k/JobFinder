import { ashbyJobs, greenhouseJobs, himalayasJob, jobicy, readHimalayasPage, remotive, titleFacts } from './feeds.ts';
import {
  ashby,
  boards,
  emptyDetails,
  greenhouse,
  smartBoards,
  referenceSchema,
  type Details,
  type Reference,
} from '@jobfinder/shared';
import {
  fetchHimalayasBrowsePage,
  fetchHimalayasJobStatus,
  fetchHimalayasSearchPage,
  HIMALAYAS_BROWSE_PAGES,
  HIMALAYAS_SEARCH_PAGES,
  HIMALAYAS_STATUS_CHECKS,
} from './himalayas.ts';
import { z } from 'zod';

import { locationOf } from '../sources/itjobs/normalize.ts';

export type Lead = Reference & {
  applicationUrl?: string;
  jobicyUrl?: string;
  details: Details;
  published: number | null;
  expiresAt?: number | null;
  /** Set by a loader when the provider confirmed a stored job is closed. */
  closed?: boolean;
  closedAt?: number | null;
};
export type TrackedHimalayas = { id: string; expiresAt?: number | null };
export type BoardLoadContext = {
  now?: number;
  himalayasApiKey?: string;
  trackedHimalayas?: readonly TrackedHimalayas[];
};
type Board = (typeof boards)[number];
const posting = z.object({
  id: z.string(),
  name: z.string().max(500),
  releasedDate: z.iso.datetime(),
  typeOfEmployment: z.object({ label: z.string().nullish() }).nullish(),
  location: z.object({
    country: z.literal('pt'),
    city: z.string().optional(),
    region: z.string().optional(),
    hybrid: z.boolean().optional(),
    remote: z.boolean().optional(),
  }),
});
const page = z.object({ content: z.array(z.unknown()).max(100) });

function place(value = '') {
  switch (value.trim().toLowerCase()) {
    case 'lisbon':
    case 'oeiras':
    case 'porto salvo':
      return 'LISBOA';
    case 'cacia, aveiro':
    case 'ovar':
      return 'AVEIRO';
    default:
      return locationOf(value);
  }
}

export function readBoard(source: (typeof smartBoards)[number], input: unknown): Lead[] {
  const result: Lead[] = [];
  const { content } = page.parse(input);
  let valid = 0;
  for (const entry of content) {
    const row = posting.safeParse(entry);
    if (!row.success) continue;
    const { name, id, location, releasedDate } = row.data;
    const ref = referenceSchema.safeParse({ source, id });
    if (!ref.success) continue;
    valid++;
    // Devoteam prefixes titles with a division (e.g. "Distributed Cloud | ...").
    const title = source === 'Devoteam' ? name.replace(/^[^|]+\|/, '').trim() : name;
    const facts = titleFacts(title);
    if (!facts) continue;
    const district = place(location.region) ?? place(location.city) ?? null;
    // The provider uses the id "permanent" even where the label only says Full-time.
    const employment = row.data.typeOfEmployment?.label;
    const details: Details = {
      ...facts,
      district,

      workload: employment === 'Full-time' ? 'full_time' : employment === 'Part-time' ? 'part_time' : 'unknown',
      seniority: facts.seniority === 'UNKNOWN' && employment === 'Intern' ? 'INTERNSHIP' : facts.seniority,

      model: location.hybrid ? 'hybrid' : location.remote ? 'remote' : 'unknown',
    };
    result.push({ ...ref.data, details, published: Date.parse(releasedDate) });
  }
  if (content.length && !valid) throw new Error('Unrecognised postings');
  return result;
}

export async function fetchBoard(
  source: Board,
  signal: AbortSignal,
  context: BoardLoadContext = {},
): Promise<Lead[]> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(source === 'Himalayas' ? 25000 : 15000)]);
  if (source === 'Himalayas') return fetchHimalayas(context, deadline);
  if (source === 'Jobicy')
    return jobicy(await getJson('https://jobicy.com/api/jobs?count=100&geo=portugal', deadline));
  if (source === 'Remotive')
    return remotive(await getJson('https://remotive.com/api/remote-jobs?limit=100', deadline));
  if (ashby.some((board) => board === source))
    return ashbyJobs(
      source as (typeof ashby)[number],
      await getJson(
        'https://api.ashbyhq.com/posting-api/job-board/' +
          (source === 'EverAI' ? 'everai' : source === 'Zego' ? 'zego' : 'ashby') +
          '?includeCompensation=false',
        deadline,
      ),
    );
  if (greenhouse.some((board) => board === source))
    return greenhouseJobs(
      source as (typeof greenhouse)[number],
      await getJson(
        'https://boards-api.greenhouse.io/v1/boards/' +
          (source === 'Talkdesk' ? 'talkdesk2' : source.toLowerCase()) +
          '/jobs',
        deadline,
      ),
    );
  const leads = new Map<string, Lead>();
  const metadata = page.extend({ offset: z.int().nonnegative(), totalFound: z.int().nonnegative() });
  let offset = 0;
  // Bound requests even if the provider keeps growing its reported total.
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await fetchRetry(
      'https://api.smartrecruiters.com/v1/companies/' + source + '/postings?country=pt&limit=100&offset=' + offset,
      { redirect: 'error', signal: deadline },
    );
    if (!response.ok) throw new Error('Board unavailable');
    const data = metadata.parse(await response.json());
    if (data.offset !== offset || (!data.content.length && offset < data.totalFound))
      throw new Error('Invalid page sequence');
    for (const lead of readBoard(source as (typeof smartBoards)[number], data)) leads.set(lead.id, lead);
    // Advance by raw rows, including titles discarded by our filters.
    offset += data.content.length;
    if (offset >= data.totalFound) return [...leads.values()];
  }
  throw new Error('Board exceeded page limit');
}

async function fetchHimalayas(context: BoardLoadContext, signal: AbortSignal): Promise<Lead[]> {
  const now = context.now ?? Date.now();
  const options = { apiKey: context.himalayasApiKey, signal };
  const leads = new Map<string, Lead>();
  for (let page = 1; page <= HIMALAYAS_SEARCH_PAGES; page++) {
    const parsed = readHimalayasPage(await fetchHimalayasSearchPage(page, options), now);
    for (const lead of parsed.leads) if (!leads.has(lead.id)) leads.set(lead.id, lead);
    if (parsed.empty) break;
  }
  let cursor: string | undefined;
  for (let page = 0; page < HIMALAYAS_BROWSE_PAGES; page++) {
    const parsed = readHimalayasPage(await fetchHimalayasBrowsePage(cursor, options), now);
    for (const lead of parsed.leads) if (!leads.has(lead.id)) leads.set(lead.id, lead);
    if (!parsed.nextCursor) break;
    cursor = parsed.nextCursor;
  }
  const missing = (context.trackedHimalayas ?? [])
    .filter((item) => !leads.has(item.id))
    .filter((item) => item.expiresAt == null || item.expiresAt > now)
    .slice(0, HIMALAYAS_STATUS_CHECKS);
  for (const item of missing) {
    const result = await fetchHimalayasJobStatus(item.id, options);
    if (result.status === 'closed' || result.status === 'not_found') {
      leads.set(item.id, {
        source: 'Himalayas',
        id: item.id,
        details: emptyDetails,
        published: null,
        closed: true,
        closedAt: result.status === 'closed' ? (result.closedAt ?? null) : null,
      });
    } else if (result.status === 'open') {
      const refreshed = himalayasJob(result.job, now).lead;
      if (refreshed && refreshed.id === item.id) leads.set(item.id, refreshed);
    }
  }
  return [...leads.values()];
}

async function getJson(url: string, signal: AbortSignal) {
  const res = await fetchRetry(url, { signal, redirect: 'error' });
  if (!res.ok) throw new Error('Feed unavailable');
  return res.json();
}

async function fetchRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, init);
    if (response.status !== 429 && (response.status < 500 || response.status > 599)) return response;
    if (attempt === 2) return response;
    const retryAfter = response.headers.get('retry-after');
    const seconds = retryAfter ? Number(retryAfter) : NaN;
    const delay = Number.isFinite(seconds)
      ? Math.min(10000, Math.max(200, seconds * 1000))
      : 200 * 2 ** attempt;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw new Error('Retry exhausted');
}
