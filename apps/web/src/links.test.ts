import { expect, test } from 'vitest';
import { references, alertLinks } from './links.ts';
import { link } from '@jobfinder/shared';

test('canonical identities only, no slugs, login data, query secrets or lookalike domains', () => {
  const refs = references(`https://www.linkedin.com/comm/jobs/view/123?tracking=private
 https://pt.linkedin.com/jobs/view/job-name-123/ https://www.net-empregos.com/432/a-name/
 https://pt.indeed.com/viewjob?jk=0123456789abcdef&tracking=secret
 https://www.linkedin.com.example.org/jobs/view/345 https://evil@www.linkedin.com/jobs/view/345
 https://jobs.smartrecruiters.com/BoschGroup/71234-slug https://www.itjobs.pt/oferta/123`);
  expect(refs.map(link)).toEqual([
    'https://www.linkedin.com/jobs/view/123/',
    'https://www.net-empregos.com/432/',
    'https://pt.indeed.com/viewjob?jk=0123456789abcdef',
    'https://jobs.smartrecruiters.com/BoschGroup/71234',
  ]);
});
test('decodes an email locally without keeping sender or tracking link', async () => {
  const buf = new TextEncoder().encode(
    'From: person@example.com\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<a href=3D"https://www.linkedin.com/comm/jobs/vi=\r\new/123?x=3Dprivate">Link</a>',
  );
  expect(await alertLinks(buf.buffer)).toEqual([{ source: 'LinkedIn', id: '123' }]);
  await expect(alertLinks(new ArrayBuffer(2000001))).rejects.toThrow();
});
