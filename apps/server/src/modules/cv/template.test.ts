import { test, expect } from 'vitest';
import { profileSchema, selectEvidence, template } from './template.ts';
const general = { title: 'Engineering student', summary: 'Working on personal projects', tags: [] };
const special = { ...general, target: 'LinkedIn:100', title: 'Application for Example Ltd' };
const project = { name: 'Service', stack: 'Node', bullets: ['Built a <script> test.'], tags: ['NODEJS'] };
const profile = profileSchema.parse({
  name: 'Example',
  location: 'Lisboa',
  email: 'user@example.org',
  github: 'test',
  linkedin: 'test',
  education: 'Student',
  languages: 'Portuguese',
  freelance: 'Websites',
  headlines: [special, general],
  skills: [{ group: 'Programming', text: 'Node', tags: ['NODEJS'] }],
  projects: [project, { ...project, name: 'Lab', tags: ['LINUX'] }],
});
const target = { role: null, skills: [] };
test('targeted wording is scoped to one reference even for the same role', () => {
  expect(template(profile, target, undefined, 'LinkedIn:100')).toContain(special.title);
  for (const key of [undefined, 'Indeed:100', 'LinkedIn:101'])
    expect(template(profile, target, undefined, key)).not.toContain(special.title);
  expect(profileSchema.safeParse({ ...profile, headlines: [special] }).success).toBe(false);
});
test('job evidence reorders approved claims without adding skills', () => {
  expect(selectEvidence(profile, { role: null, skills: ['LINUX'] }).projects[0]?.name).toBe('Lab');
  expect(selectEvidence(profile, { role: null, skills: ['NODEJS'] }).projects[0]?.name).toBe('Service');
  expect(template(profile, { role: null, skills: ['KUBERNETES'] })).not.toContain('KUBERNETES');
});
test('escapes text and validates profile URLs', () => {
  const html = template(profile, target);
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('<img');
  expect(profileSchema.safeParse({ ...profile, github: 'https://example.com' }).success).toBe(false);
});
