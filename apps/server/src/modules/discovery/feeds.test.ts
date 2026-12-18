import { expect, test } from 'vitest';
import { link } from '@jobfinder/shared';
import { greenhouseJobs, jobicy } from './feeds.ts';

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
