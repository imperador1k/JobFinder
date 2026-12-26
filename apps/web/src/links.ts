import { validJobicyUrl, validRemotiveUrl, smartBoards, link, referenceSchema, type Reference } from '@jobfinder/shared';

export function references(text: string): Reference[] {
  const found = new Map<string, Reference>();
  for (const [raw] of text.matchAll(/https?:\/\/[^\s<>"'\x60]+/gi)) {
    const u = URL.parse(raw.replaceAll('&amp;', '&').replace(/[),.;]+$/, ''));
    if (!u || u.username || u.password || u.port) continue;
    const host = u.hostname;
    let jobicyUrl: string | undefined;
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
    } else if (host === 'jobicy.com') {
      id = u.pathname.match(/^\/jobs\/(\d+)-/)?.[1];
      jobicyUrl = 'https://jobicy.com' + u.pathname;
      if (!id || !validJobicyUrl(id, jobicyUrl)) continue;
      source = 'Jobicy';
    } else if (host === 'remotive.com') {
      id = u.pathname.match(/^\/remote-jobs\/(?:[a-z0-9-]+\/)?[a-z0-9-]+-(\d+)\/?$/i)?.[1];
      if (!id || !validRemotiveUrl(id, 'https://remotive.com' + u.pathname)) continue;
      source = 'Remotive';
    } else if (host === 'himalayas.app') {
      const match = u.pathname.match(
        /^\/companies\/([A-Za-z0-9][A-Za-z0-9-]{0,99})\/jobs\/([A-Za-z0-9][A-Za-z0-9-]{0,149})\/?$/,
      );
      if (!match) continue;
      source = 'Himalayas';
      id = match[1] + '/' + match[2];
    } else if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
      const match = u.pathname.match(/^\/(cloudflare|datadog|feedzai|pagerduty)\/jobs\/(\d+)\/?$/i);
      if (!match) continue;
      source = (
        { cloudflare: 'Cloudflare', datadog: 'Datadog', feedzai: 'Feedzai', pagerduty: 'PagerDuty' } as Record<
          string,
          string
        >
      )[match[1]!.toLowerCase()];
      id = match[2];
    } else if (['www.cloudflare.com', 'careers.feedzai.com', 'careers.datadoghq.com'].includes(host)) {
      source =
        host === 'www.cloudflare.com' ? 'Cloudflare' : host === 'careers.feedzai.com' ? 'Feedzai' : 'Datadog';
      id = u.searchParams.get('gh_jid') ?? undefined;
    } else if (host === 'jobs.smartrecruiters.com') {
      const [, company, slug] = u.pathname.split('/');
      source = smartBoards.find((b) => b === company);
      id = slug?.split('-')[0];
    }
    const result = referenceSchema.safeParse({ source, id });
    if (result.success) {
      const ref = jobicyUrl ? { ...result.data, jobicyUrl } : result.data;
      const clean = 'https://' + host + u.pathname;
      const candidate = { ...ref, applicationUrl: clean };
      const useOriginal = link(candidate) === clean && clean !== link(ref);
      const key = result.data.source + ':' + result.data.id;
      if (useOriginal || !found.has(key)) found.set(key, useOriginal ? candidate : ref);
    }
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
