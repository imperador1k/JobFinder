import { expect, test } from 'vitest';
import { canAnalyse, link, referenceSchema } from '@jobfinder/shared';
import { ashbyJobs, greenhouseJobs, himalayas, jobicy, readHimalayasPage, remotive } from './feeds.ts';

const row = {
  id: 123,
  title: 'Software Engineer Intern (2027)',
  location: { name: 'In-Office' },
  metadata: [{ name: 'Job Posting Location', value: ['Lisbon, Portugal'] }],
  first_published: '2026-10-05T22:42:06-04:00',
};
test('reads Greenhouse structured posting locations and ignores unrelated metadata', () => {
  const rows = greenhouseJobs('Cloudflare', {
    jobs: [
      row,
      { ...row, metadata: [{ name: 'Cost Center', value: 'Portugal' }] },
      { ...row, location: { name: 'Austin' }, metadata: null },
    ],
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]?.details).toMatchObject({
    district: 'LISBOA',
    model: 'on_site',
    role: 'SOFTWARE_DEVELOPMENT',
    seniority: 'INTERNSHIP',
    paid: 'unknown',
  });
  expect(link(rows[0]!)).toBe('https://boards.greenhouse.io/cloudflare/jobs/123?gh_jid=123');
});
test('does not infer a single district from several offices', () => {
  expect(
    greenhouseJobs('Feedzai', { jobs: [{ ...row, metadata: null, location: { name: 'Porto or Lisbon' } }] })[0]
      ?.details.district,
  ).toBeNull();
});
test('reads verified Talkdesk Greenhouse jobs', () => {
  const talkdesk = greenhouseJobs('Talkdesk', { jobs: [row] });
  expect(talkdesk).toHaveLength(1);
  expect(talkdesk[0]?.details).toMatchObject({
    district: 'LISBOA',
    model: 'on_site',
    role: 'SOFTWARE_DEVELOPMENT',
  });
  expect(link(talkdesk[0]!)).toContain('job-boards.greenhouse.io/talkdesk2/jobs/123');
});
test('reads Ashby public postings and preserves their UUID links', () => {
  const id = '1033b784-bec6-4c5c-95c8-93154e9963c0';
  const [lead] = ashbyJobs('EverAI', {
    jobs: [{
      id,
      title: 'Junior Linux Support Engineer',
      location: 'Remote - Europe',
      secondaryLocations: ['Portugal'],
      employmentType: 'Full time',
      publishedAt: '2026-10-05T22:42:06+00:00',
      jobUrl: `https://jobs.ashbyhq.com/everai/${id}`,
    }],
  });
  expect(lead?.details).toMatchObject({
    role: 'LINUX_ADMINISTRATION',
    seniority: 'JUNIOR',
    model: 'remote',
    workload: 'full_time',
  });
  expect(link(lead!)).toBe(`https://jobs.ashbyhq.com/everai/${id}`);
});
const url = 'https://jobicy.com/jobs/123-backend-developer';
const remote = {
  id: 123,
  jobTitle: 'Backend Developer',
  url,
  jobDescription: 'private@example.org',
  jobLevelSlugs: ['junior'],
  jobTypeSlugs: ['full-time'],
  pubDate: '2026-10-05T22:42:06+00:00',
};
const feed = { success: true, appliedFilters: { geo: 'portugal' }, jobs: [remote] };
test('Jobicy keeps the canonical source URL and requires confirmation of eligibility', () => {
  const [lead] = jobicy(feed);
  expect(link(lead!)).toBe(url);
  expect(lead?.details).toMatchObject({
    model: 'remote',
    portugal: 'unknown',
    role: 'BACKEND_DEVELOPMENT',
    seniority: 'JUNIOR',
    workload: 'full_time',
  });
  expect(JSON.stringify(lead)).not.toContain('private');
  expect(() => jobicy({ ...feed, appliedFilters: { geo: 'france' } })).toThrow();
});
test.each([
  url + '?secret=1',
  url.replace('123', '12'),
  url.replace('jobicy.com', 'jobicy.com.evil.test'),
  url + '/../a',
])('rejects invalid URLs', (bad) => {
  expect(() => jobicy({ ...feed, jobs: [{ ...remote, url: bad }] })).toThrow();
});

test('Remotive imports only Portugal-compatible remote roles and retains attributed job links', () => {
  const [lead] = remotive({
    jobs: [
      {
        id: 901,
        url: 'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901',
        title: 'Junior Linux Engineer',
        candidate_required_location: 'Portugal or Worldwide',
        job_type: 'full_time',
        publication_date: '2026-10-05T22:42:06Z',
      },
      {
        id: 902,
        url: 'https://remotive.com/remote-jobs/software-dev/backend-engineer-902',
        title: 'Backend Engineer',
        candidate_required_location: 'United States only',
      },
    ],
  });
  expect(lead).toMatchObject({
    source: 'Remotive',
    id: '901',
    applicationUrl: 'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901',
    details: {
      role: 'LINUX_ADMINISTRATION',
      seniority: 'JUNIOR',
      model: 'remote',
      portugal: 'yes',
      workload: 'full_time',
    },
  });
  expect(link(lead!)).toBe(lead!.applicationUrl);
});

const himalayasNow = Date.parse('2026-12-10T08:00:00Z');
const himalayasApplicationLink =
  'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api';
const himalayasRow = {
  title: 'Junior Linux Engineer',
  companySlug: 'acme',
  employmentType: 'Full Time',
  seniority: ['Entry-level'],
  locationRestrictions: [],
  pubDate: Math.floor(Date.parse('2026-12-01T00:00:00Z') / 1000),
  expiryDate: Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000),
  applicationLink: himalayasApplicationLink,
  guid: 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer',
};
const himalayasPage = (
  overrides: Record<string, unknown> = {},
  jobs: unknown[] = [{ ...himalayasRow, ...overrides }],
) => ({
  updatedAt: himalayasRow.pubDate,
  offset: 0,
  limit: 20,
  totalCount: jobs.length,
  jobs,
});

test('Himalayas keeps controlled facts and API application links, discarding raw provider text', () => {
  const marker = 'private-marker@example.org';
  const [lead] = himalayas(
    himalayasPage(
      {},
      [
        {
          ...himalayasRow,
          title: 'Junior Linux Engineer ' + marker,
          excerpt: 'excerpt ' + marker,
          companyName: 'Acme ' + marker,
          companyLogo: 'https://example.com/' + marker,
          description: '<p>' + marker + '</p>',
          categories: [marker],
          parentCategories: [marker],
          currency: 'USD',
          salaryPeriod: 'annual',
          minSalary: 1,
          maxSalary: 2,
          timezoneRestrictions: [0],
        },
      ],
    ),
    himalayasNow,
  );
  expect(lead).toMatchObject({
    source: 'Himalayas',
    id: 'acme/junior-linux-engineer',
    applicationUrl: himalayasApplicationLink,
    details: {
      role: 'LINUX_ADMINISTRATION',
      seniority: 'JUNIOR',
      model: 'remote',
      portugal: 'yes',
      workload: 'full_time',
    },
    published: himalayasRow.pubDate * 1000,
    expiresAt: himalayasRow.expiryDate * 1000,
  });
  expect(link(lead!)).toBe(himalayasApplicationLink);
  expect(canAnalyse('Himalayas')).toBe(false);
  expect(JSON.stringify(lead)).not.toContain(marker);
  expect(JSON.stringify(lead)).not.toContain('example.org');
});

test('Himalayas filters ineligible or expired jobs and validates official job URLs', () => {
  expect(himalayas(himalayasPage({ locationRestrictions: ['United States'] }), himalayasNow)).toEqual([]);
  expect(himalayas(himalayasPage({ locationRestrictions: ['Portugal'] }), himalayasNow)).toHaveLength(1);
  expect(
    himalayas(himalayasPage({ expiryDate: Math.floor(himalayasNow / 1000) }), himalayasNow),
  ).toEqual([]);
  expect(
    himalayas(
      himalayasPage({
        applicationLink: himalayasApplicationLink.replace('utm_source=api', 'utm_source=other'),
      }),
      himalayasNow,
    ),
  ).toEqual([]);
  expect(
    himalayas(
      himalayasPage({
        guid: 'https://evil.example/companies/acme/jobs/junior-linux-engineer',
      }),
      himalayasNow,
    ),
  ).toEqual([]);
  expect(
    himalayas(himalayasPage({ companySlug: 'other' }), himalayasNow),
  ).toEqual([]);
  expect(referenceSchema.safeParse({ source: 'Himalayas', id: 'acme/junior-linux-engineer' }).success).toBe(
    true,
  );
  expect(referenceSchema.safeParse({ source: 'Himalayas', id: 'acme/junior-linux-engineer?x' }).success).toBe(
    false,
  );
  expect(
    link({
      source: 'Himalayas',
      id: 'acme/junior-linux-engineer',
      applicationUrl: 'https://evil.example/companies/acme/jobs/junior-linux-engineer',
    }),
  ).toBe('https://himalayas.app/companies/acme/jobs/junior-linux-engineer');
});

test('Himalayas maps structured seniority and employment types conservatively', () => {
  const entry = himalayas(
    himalayasPage({
      title: 'Support Engineer',
      seniority: ['Entry-level'],
      employmentType: 'Part Time',
    }),
    himalayasNow,
  )[0];
  expect(entry?.details).toMatchObject({ seniority: 'ENTRY_LEVEL', workload: 'part_time' });
  const multiple = himalayas(
    himalayasPage({ title: 'Support Engineer', seniority: ['Mid-level', 'Senior'] }),
    himalayasNow,
  )[0];
  expect(multiple?.details.seniority).toBe('UNKNOWN');
  const intern = himalayas(
    himalayasPage({ title: 'Support Engineer', seniority: [], employmentType: 'Intern' }),
    himalayasNow,
  )[0];
  expect(intern?.details).toMatchObject({ seniority: 'INTERNSHIP', workload: 'unknown' });
});

test('Himalayas rejects malformed pages with controlled errors that do not echo provider text', () => {
  const marker = 'private@example.org';
  expect(() =>
    himalayas({ updatedAt: 0, offset: 0, limit: 20, totalCount: 1, jobs: [{ title: marker }] }, himalayasNow),
  ).toThrow('Invalid Himalayas feed');
  let message = '';
  try {
    readHimalayasPage({ updatedAt: marker, jobs: [marker] }, himalayasNow);
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain('Invalid Himalayas page');
  expect(message).not.toContain(marker);
});
