import { boards, link, referenceSchema, type Reference } from '@jobfinder/shared';

export function references(text: string): Reference[] {
  const found = new Map<string, Reference>();
  for (const [raw] of text.matchAll(/https?:\/\/[^\s<>"'\x60]+/gi)) {
    const u = URL.parse(raw.replaceAll('&amp;', '&').replace(/[),.;]+$/, ''));
    if (!u || u.username || u.password || u.port) continue;
    const host = u.hostname;
    let source: string | undefined, id: string | undefined;
    if (/^(?:[a-z]{2}\.|www\.)?linkedin\.com$/.test(host)) {
      source = 'LinkedIn';
      id =
        u.pathname.match(/^\/(?:comm\/)?jobs\/view\/(?:[^/]+-)?(\d+)\/?$/)?.[1] ??
        (u.pathname.startsWith('/jobs/search') ? (u.searchParams.get('currentJobId') ?? undefined) : undefined);
    } else if (/^(?:www\.)?net-empregos\.com$/.test(host)) {
      source = 'Net-Empregos';
      id = u.pathname.match(/^\/(\d+)(?:\/|$)/)?.[1];
    } else if (/^(?:pt\.|www\.)?indeed\.com$/.test(host)) {
      source = 'Indeed';
      id = u.searchParams.get('jk') ?? u.searchParams.get('vjk') ?? undefined;
    } else if (host === 'jobs.smartrecruiters.com') {
      const [, company, slug] = u.pathname.split('/');
      source = boards.find((b) => b === company);
      id = slug?.split('-')[0];
    }
    const result = referenceSchema.safeParse({ source, id });
    if (result.success) found.set(link(result.data), result.data);
  }
  return [...found.values()];
}
export async function alertLinks(buffer: ArrayBuffer) {
  if (buffer.byteLength > 2_000_000) throw new Error('Mensagem demasiado grande');
  const { default: PostalMime } = await import('postal-mime');
  const mail = await PostalMime.parse(buffer);
  // Never render mail HTML or fetch images and redirects.
  return references([mail.text, mail.html].join('\n'));
}
