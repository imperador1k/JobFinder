import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  candidateProfileSchema,
  legacyProfileSchema,
  legacyToCandidate,
  type CandidateProfile,
  type CvContent,
  type Profile,
} from '@jobfinder/shared';
import { buildCvContent } from './content.ts';

export { profileSchema, type Profile } from '@jobfinder/shared';

type LegacyProject = { name: string; stack: string; bullets: string[]; tags: string[] };

/** Kept for callers and tests of the legacy profile. New code uses buildCvContent. */
export function selectEvidence(
  p: Profile | CandidateProfile,
  d: { role: string | null; skills: string[] },
  key?: string,
): { headline: { title: string; summary?: string }; projects: LegacyProject[]; skills: { group: string; text: string }[] } {
  if (!('version' in p)) {
    function rank<T extends { tags: string[] }>(entries: T[]) {
      const score = (item: T) =>
        (d.role && item.tags.includes(d.role) ? 4 : 0) + d.skills.filter((s) => item.tags.includes(s)).length;
      return entries.slice().sort((a, b) => score(b) - score(a));
    }
    return {
      headline:
        p.headlines.find((h) => h.target && h.target === key) ?? rank(p.headlines.filter((h) => !h.target))[0]!,
      projects: rank(p.projects).slice(0, 4),
      skills: rank(p.skills),
    };
  }
  const { content } = buildCvContent(p, { role: d.role as never, skills: d.skills as never }, key);
  return {
    headline: { title: content.headline, summary: content.summary },
    projects: content.entries
      .filter((e) => e.source === 'project')
      .map((e) => ({ name: e.title, stack: e.stack, bullets: e.bullets, tags: [] })),
    skills: content.skills.map((s) => ({ group: s.label, text: s.text })),
  };
}

const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function contactLinks(profile: CandidateProfile): string {
  const p = profile.personal;
  const parts: string[] = [];
  parts.push(`<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>`);
  if (p.github) {
    const handle = p.github;
    parts.push(`<a href="https://github.com/${esc(handle)}">github.com/${esc(handle)}</a>`);
  }
  if (p.linkedin) {
    const handle = p.linkedin;
    parts.push(`<a href="https://www.linkedin.com/in/${esc(handle)}/">linkedin.com/in/${esc(handle)}</a>`);
  }
  if (p.portfolio) {
    let shown = p.portfolio;
    try {
      const url = new URL(p.portfolio);
      shown = (url.hostname.replace(/^www\./, '') + url.pathname).replace(/\/$/, '');
    } catch {
      /* validated by schema */
    }
    parts.push(`<a href="${esc(p.portfolio)}">${esc(shown)}</a>`);
  }
  if (p.phone) parts.push(`<a href="tel:${esc(p.phone.replace(/[^+0-9]/g, ''))}">${esc(p.phone)}</a>`);
  return parts.join(' ');
}

export function templateHtml(profile: CandidateProfile, content: CvContent, photo?: Buffer): string {
  const p = profile.personal;
  const name = p.displayName || p.fullName;
  const hasEntries = content.entries.length > 0;
  const hasLanguages = content.languages.length > 0;
  const educationHtml = content.education
    .map(
      (e) =>
        `<div><div class="edu-degree">${esc(e.degree)}</div>` +
        (e.institution ? `<div class="edu-inst">${esc(e.institution)}</div>` : '') +
        (e.dates ? `<div class="edu-dates">${esc(e.dates)}</div>` : '') +
        `</div>`,
    )
    .join('');
  const languagesHtml = content.languages
    .map((l) => `<div class="lang">${l.level ? `<b>${esc(l.name)}:</b> ${esc(l.level)}` : esc(l.name)}</div>`)
    .join('');
  const entriesHtml = content.entries
    .map((entry) => {
      const title = entry.link ? `<a href="${esc(entry.link)}">${esc(entry.title)}</a>` : esc(entry.title);
      const heading = entry.organization ? `${title} <span class="org">— ${esc(entry.organization)}</span>` : title;
      const category = [entry.category, entry.period].filter(Boolean).join(' · ');
      return (
        `<article class="entry">` +
        `<div class="entry-head"><h3>${heading}</h3><span class="category">${esc(category)}</span></div>` +
        (entry.stack ? `<p class="stack">${esc(entry.stack)}</p>` : '') +
        (entry.bullets.length ? `<ul>${entry.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '') +
        `</article>`
      );
    })
    .join('');
  const skillsHtml = content.skills.map((s) => `<p class="skill"><b>${esc(s.label)}</b> ${esc(s.text)}</p>`).join('');
  const photoHtml = photo ? `<img class="photo" alt="" src="data:image/jpeg;base64,${photo.toString('base64')}">` : '';
  const title = [name, content.headline].filter(Boolean).join(' | ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'">
<title>${esc(title)}</title>
<style>${buildCss()}</style></head><body><main data-template-version="2">
<header class="${photo ? 'with-photo' : 'no-photo'}">${photoHtml}
<div class="identity">
<h1>${esc(name)}</h1>
${content.headline ? `<p class="headline">${esc(content.headline)}</p>` : ''}
<p class="contact">${contactLinks(profile)}</p>
<p class="location">${esc(p.location)}${p.availability ? ` · ${esc(p.availability)}` : ''}</p>
</div></header>
${content.summary ? `<section class="profile"><h2>Professional Profile</h2><div class="body"><p>${esc(content.summary)}</p></div></section>` : ''}
${content.skills.length ? `<section><h2>Technical Skills</h2><div class="body skills">${skillsHtml}</div></section>` : ''}
${hasEntries ? `<section><h2>Relevant Experience &amp; Projects</h2><div class="body entries">${entriesHtml}</div></section>` : ''}
${content.education.length || hasLanguages ? `<section><h2>Education &amp; Languages</h2><div class="body columns"><div class="col">${educationHtml}</div><div class="col">${languagesHtml}</div></div></section>` : ''}
</main></body></html>`;
}

let cssCache: string | undefined;
function buildCss(): string {
  if (cssCache) return cssCache;
  cssCache = `${fontCss()}
@page { size: 210mm 297mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: "Liberation Sans CV", "Liberation Sans", Arial, sans-serif; font-size: 8.5pt; line-height: 1.2; color: #333333; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
main { width: 210mm; padding: 28.75pt 44.7pt 28.35pt; background: #fff; overflow-wrap: break-word; }
header { position: relative; height: 102.9pt; border-bottom: 1.25pt solid #777777; padding-top: 9pt; }
header.no-photo .identity { padding-right: 0; }
header .identity { padding-right: 140pt; }
h1 { font-family: "Noto Serif CV", Georgia, serif; font-weight: 400; font-size: 25.5pt; line-height: 1.12; color: #191919; margin: 0; letter-spacing: 0; }
.headline { font-family: "Liberation Sans CV", sans-serif; font-weight: 700; font-size: 9pt; line-height: 1.15; color: #a94f43; margin: 5pt 0 0; }
.contact { font-size: 8pt; line-height: 1.25; color: #555555; margin: 4pt 0 0; }
.contact a { color: #555555; text-decoration: none; }
.contact a + a { margin-left: 11pt; }
.location { font-size: 8pt; line-height: 1.25; color: #666666; margin: 0; }
img.photo { position: absolute; right: 0; top: 0; width: 70.55pt; height: 86.4pt; object-fit: cover; display: block; }
section { margin: 0; }
h2 { font-family: "Noto Serif CV", Georgia, serif; font-weight: 400; font-style: italic; font-size: 10pt; line-height: 1.2; color: #454545; margin: 5.5pt 0 0; padding: 0 0 2.2pt; border-bottom: 0.6pt solid #c8c8c8; break-after: avoid; }
.body { padding-top: 2.6pt; }
p { margin: 0; }
.profile p { line-height: 1.2; color: #333333; }
.skills .skill { line-height: 1.2; margin: 0 0 0.8pt; }
.skill b { color: #222222; font-weight: 700; }
.entries .entry { margin-top: 4.6pt; }
.entries .entry:first-child { margin-top: 0; }
.entry-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8pt; }
h3 { font-family: "Liberation Sans CV", sans-serif; font-weight: 700; font-size: 9pt; line-height: 1.15; color: #222222; margin: 0; }
h3 a { color: inherit; text-decoration: none; }
.org { font-weight: 400; }
.category { font-style: italic; font-size: 8pt; line-height: 1.15; color: #8a817d; white-space: nowrap; }
.stack { font-size: 8pt; line-height: 1.18; color: #a94f43; margin: 0.5pt 0 0; }
ul { margin: 0.8pt 0 0; padding: 0 0 0 10pt; list-style: none; }
li { position: relative; font-size: 8pt; line-height: 1.21; color: #333333; margin: 0 0 0.4pt; }
li::before { content: "-"; position: absolute; left: -7.8pt; color: #8a817d; }
.columns { display: grid; grid-template-columns: 246.25pt minmax(0, 1fr); column-gap: 0; padding-left: 6.75pt; padding-top: 4.7pt; }
.col > div { margin-bottom: 3pt; }
.edu-degree { font-weight: 700; font-size: 8.5pt; line-height: 1.18; color: #222222; }
.edu-inst { font-size: 8pt; line-height: 1.18; color: #444444; }
.edu-dates { font-size: 8pt; line-height: 1.18; color: #888888; }
.lang { font-size: 8.5pt; line-height: 1.22; color: #222222; margin-bottom: 3pt; }
.lang b { font-weight: 700; }
`;
  return cssCache;
}

let fontCssCache: string | undefined;
function fontCss(): string {
  if (fontCssCache) return fontCssCache;
  const base = resolve(import.meta.dirname, '../../../assets/fonts');
  const load = (file: string) => readFileSync(resolve(base, file)).toString('base64');
  const face = (family: string, file: string, weight: string, style: string) =>
    `@font-face { font-family: "${family}"; src: url(data:font/woff2;base64,${load(file)}) format("woff2"); font-weight: ${weight}; font-style: ${style}; font-display: block; }`;
  fontCssCache = [
    face('Noto Serif CV', 'NotoSerif-Regular.woff2', '400', 'normal'),
    face('Noto Serif CV', 'NotoSerif-Italic.woff2', '400', 'italic'),
    face('Liberation Sans CV', 'LiberationSans-Regular.woff2', '400', 'normal'),
    face('Liberation Sans CV', 'LiberationSans-Bold.woff2', '700', 'normal'),
    face('Liberation Sans CV', 'LiberationSans-Italic.woff2', '400', 'italic'),
  ].join('\n');
  return fontCssCache;
}

/** Legacy and compatibility entry point: accepts a parsed legacy or v2 profile. */
export function template(
  input: Profile | CandidateProfile,
  details: { role: string | null; skills: string[] },
  photo?: Buffer,
  key?: string,
  _selection?: unknown,
): string {
  const profile =
    'version' in input ? candidateProfileSchema.parse(input) : legacyToCandidate(legacyProfileSchema.parse(input));
  const { content } = buildCvContent(profile, { role: details.role as never, skills: details.skills as never }, key);
  return templateHtml(profile, content, photo);
}
