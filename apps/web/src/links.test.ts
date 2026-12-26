import { expect, test } from 'vitest';
import { references, alertLinks } from './links.ts';
import { link } from '@jobfinder/shared';

test('canonical identities only, safe job slugs, no login data, query secrets or lookalike domains', () => {
  const refs = references(`https://www.linkedin.com/comm/jobs/view/123?tracking=private
 https://pt.linkedin.com/jobs/view/job-name-123/ https://www.net-empregos.com/432/a-name/
 https://pt.indeed.com/viewjob?jk=0123456789abcdef&tracking=secret
 https://www.linkedin.com.example.org/jobs/view/345 https://evil@www.linkedin.com/jobs/view/345
 https://jobs.smartrecruiters.com/BoschGroup/71234-slug https://www.itjobs.pt/oferta/123`);
  expect(refs.map(link)).toEqual([
    'https://www.linkedin.com/jobs/view/123/',
    'https://www.net-empregos.com/432/a-name/',
    'https://pt.indeed.com/viewjob?jk=0123456789abcdef',
    'https://jobs.smartrecruiters.com/BoschGroup/71234-slug',
  ]);
});
test('decodes an email locally without keeping sender or tracking link', async () => {
  const buf = new TextEncoder().encode(
    'From: person@example.com\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<a href=3D"https://www.linkedin.com/comm/jobs/vi=\r\new/123?x=3Dprivate">Link</a>',
  );
  expect(await alertLinks(buf.buffer)).toEqual([{ source: 'LinkedIn', id: '123' }]);
  await expect(alertLinks(new ArrayBuffer(2000001))).rejects.toThrow();
});
test('normalises supported hiring pages and removes tracking strings', () => {
  const refs = references(
    'https://job-boards.greenhouse.io/cloudflare/jobs/8245197?tracking=a https://jobicy.com/jobs/123-linux-admin?utm_source=email https://careers.feedzai.com/job_description?gh_jid=345&test=private https://www.cloudflare.com/careers/jobs/?gh_jid=8245197',
  );
  expect(refs.map(link)).toEqual([
    'https://boards.greenhouse.io/cloudflare/jobs/8245197?gh_jid=8245197',
    'https://jobicy.com/jobs/123-linux-admin',
    'https://careers.feedzai.com/job_description?gh_jid=345',
  ]);
});
test('recognises Remotive postings for local import and rejects tracking or lookalike links', () => {
  const refs = references(
    'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901 https://remotive.com/remote-jobs/software-dev/backend-engineer-902?tracking=x https://remotive.com.example.org/remote-jobs/software-dev/role-903',
  );
  expect(refs).toHaveLength(2);
  expect(refs).toMatchObject([
    { source: 'Remotive', id: '901', applicationUrl: 'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901' },
    { source: 'Remotive', id: '902', applicationUrl: 'https://remotive.com/remote-jobs/software-dev/backend-engineer-902' },
  ]);
  expect(link({
    ...refs[0]!,
    applicationUrl: 'https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901',
  })).toBe('https://remotive.com/remote-jobs/software-dev/junior-linux-engineer-901');
});

test('recognises Himalayas job pages and strips tracking query strings', () => {
  const refs = references(
    'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api https://himalayas.app/companies/acme/jobs/other-role https://himalayas.app.example.org/companies/acme/jobs/evil-role https://himalayas.app/companies/acme/jobs/',
  );
  expect(refs).toMatchObject([
    { source: 'Himalayas', id: 'acme/junior-linux-engineer' },
    { source: 'Himalayas', id: 'acme/other-role' },
  ]);
  expect(refs.map(link)).toEqual([
    'https://himalayas.app/companies/acme/jobs/junior-linux-engineer',
    'https://himalayas.app/companies/acme/jobs/other-role',
  ]);
  expect(
    link({
      source: 'Himalayas',
      id: 'acme/junior-linux-engineer',
      applicationUrl: 'https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api',
    }),
  ).toBe('https://himalayas.app/companies/acme/jobs/junior-linux-engineer?utm_source=api');
});
