import { ROLES, TECHNOLOGIES, type Details } from '@jobfinder/shared';
import { z } from 'zod';

const line = z.string().trim().min(1).max(900);
const tags = z.array(z.union([z.enum(ROLES), z.enum(TECHNOLOGIES)])).max(40);
const project = z.strictObject({
  name: line,
  stack: line,
  bullets: z.array(line).min(1).max(4),
  tags,
});
export const profileSchema = z.strictObject({
  name: line,
  location: line,
  email: z.email(),
  github: z.string().regex(/^[\w-]+$/),
  linkedin: z.string().regex(/^[\w-]+$/),
  education: line,
  languages: line,
  headlines: z
    .array(
      z.strictObject({
        title: line,
        summary: line,
        tags,
        target: z
          .string()
          .regex(/^[A-Za-z-]+:[a-z0-9]+$/)
          .optional(),
      }),
    )
    .min(1)
    .refine((rows) => rows.some((h) => !h.target)),
  skills: z
    .array(z.strictObject({ group: line, text: line, tags }))
    .min(1)
    .max(5),
  projects: z.array(project).min(1).max(30),
  freelance: line,
});
export type Profile = z.infer<typeof profileSchema>;

export function selectEvidence(p: Profile, d: Pick<Details, 'role' | 'skills'>, key?: string) {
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
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export function template(
  p: Profile,
  d: Pick<Details, 'role' | 'skills'>,
  photo?: Buffer,
  key?: string,
  selection?: Profile['projects'],
) {
  const { headline, projects: local, skills } = selectEvidence(p, d, key);
  const projects = selection ?? local;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
 <title>${esc(p.name)} | ${esc(headline.title)}</title>
 <style>
 @page {size:A4;margin:0}
 * {box-sizing:border-box}
 body {margin:0;color:#212528;font:10.5pt/1.32 "Liberation Sans",Arial,sans-serif}
 main {width:210mm;padding:13mm 16mm 12mm}
 header {border-bottom:1pt solid #383e41;padding-bottom:11pt;min-height:${photo ? '94' : '76'}pt}
 img {float:right;width:64pt;height:78pt;object-fit:contain}
 h1,h2 {font-family:"Noto Serif",Georgia,serif;font-weight:400;margin:0}
 h1 {font-size:26pt;letter-spacing:-.7pt}
 h2 {font-size:12.5pt;font-style:italic;border-bottom:.55pt solid #b5b4b1;padding-bottom:2pt;margin:10pt 0 4pt}
 h3,p {margin:0}
 h3 {font-size:11pt;margin-top:6pt}
 .target {font-weight:bold;font-size:11pt;margin:2pt 0 5pt}
 .target,.stack {color:#b5341c}
 .contact,.stack {font-size:9.4pt}
 .contact {color:#454b50}
 a {color:inherit;text-decoration:none}
 .stack {margin:1pt 0 2pt}
 ul {margin:1pt 0 0;padding-left:13pt}
 li {padding-left:1pt;margin:1pt 0}
 li::marker {color:#b5341c}
 .skill {margin-bottom:2pt}
 .skill b {display:inline-block;min-width:100pt}
 </style></head><body><main>
 <header>${photo ? '<img alt="" src="data:image/jpeg;base64,' + photo.toString('base64') + '">' : ''}
 <h1>${esc(p.name)}</h1><p class="target">${esc(headline.title)}</p>
 <p class="contact">${esc(p.location)} &nbsp; · &nbsp; <a href="mailto:${esc(p.email)}">${esc(p.email)}</a><br>
 <a href="https://github.com/${esc(p.github)}">github.com/${esc(p.github)}</a> &nbsp; · &nbsp;
 <a href="https://www.linkedin.com/in/${esc(p.linkedin)}/">linkedin.com/in/${esc(p.linkedin)}</a></p></header>
 <h2>Profile</h2><p>${esc(headline.summary)}</p>
 <h2>Education &amp; Languages</h2><p>${esc(p.education)}</p><p>${esc(p.languages)}</p>
 <h2>Technical Skills</h2>${skills.map((s) => '<p class="skill"><b>' + esc(s.group) + '</b> ' + esc(s.text) + '</p>').join('')}
 <h2>Selected Personal Projects</h2>
 ${projects.map((x) => '<section><h3>' + esc(x.name) + '</h3><p class="stack">' + esc(x.stack) + '</p><ul>' + x.bullets.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul></section>').join('')}
 <h2>Freelance Web Development</h2><p>${esc(p.freelance)}</p>
 </main></body></html>`;
}
