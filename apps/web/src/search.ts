import type { Opportunity, Preferences } from '@jobfinder/shared';

const keywords: Record<string, string> = {
  LINUX_ADMINISTRATION: 'Linux',
  SYSTEMS_ADMINISTRATION: 'System Administrator',
  BACKEND_DEVELOPMENT: 'Backend',
  SOFTWARE_DEVELOPMENT: 'Software Engineer',
  TECHNICAL_SUPPORT: 'IT Support',
  APPLICATION_SUPPORT: 'Application Support',
  DEVOPS: 'DevOps',
  NETWORK_ENGINEERING: 'Network Engineer',
  IT_OPERATIONS: 'IT Operations',
  CLOUD_ENGINEERING: 'Cloud Engineer',
  INFRASTRUCTURE: 'Infrastructure',
  DATA_ENGINEERING: 'Data Engineer',
  DATA_ANALYSIS: 'Data Analyst',
  DATABASE_ADMINISTRATION: 'Database Administrator',
  FRONTEND_DEVELOPMENT: 'Frontend',
  FULLSTACK_DEVELOPMENT: 'Full Stack',
  MOBILE_DEVELOPMENT: 'Mobile Developer',
  QUALITY_ASSURANCE: 'QA',
};
const keyword = (code: string) => keywords[code] ?? code.replaceAll('_', ' ').toLowerCase();
export function portals(role: string, preferences: Preferences) {
  const words =
    role === 'preferred'
      ? preferences.roles.map(keyword)
      : role === 'all' || role === 'unknown'
        ? ['IT']
        : [keyword(role)];
  const linked = encodeURIComponent(words.map((w) => (w.includes(' ') ? '"' + w + '"' : w)).join(' OR '));
  const term = encodeURIComponent(words.length === 1 ? words[0]! : 'IT');
  return [
    [
      'LinkedIn',
      'https://www.linkedin.com/jobs/search/?keywords=' + linked + '&location=Portugal&f_E=1%2C2&f_TPR=r604800',
    ],
    ['Net-Empregos', 'https://www.net-empregos.com/pesquisa-empregos.asp?chaves=' + term],
    ['Indeed', 'https://pt.indeed.com/jobs?q=' + term + '&l=Portugal'],
  ] as const;
}

export function matchesRole(role: string, o: Opportunity, p: Preferences) {
  const r = o.details.role;
  if (role === 'all') return true;
  if (role === 'preferred') return !!r && p.roles.includes(r);
  if (role === 'unknown') return !r;
  return role === r;
}
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[_-]/g, ' ');
export function matchesQuery(query: string, o: Opportunity, label: (s: string) => string) {
  const d = o.details;
  const words = normalize(
    [
      o.source,
      o.id,
      d.role ?? '',
      d.role ? keyword(d.role) : '',
      label(d.role ?? 'unknown'),
      label(d.district ?? 'unknown'),
      label(d.model),
      label(d.workload),
      label(d.seniority),
      d.seniority,
      ...d.skills,
    ].join(' '),
  );
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((t) => words.includes(t));
}

export function publishedToday(o: Opportunity, now: number): boolean {
  const timestamp = o.published ?? o.added;
  const lisbonDate = (value: number) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Lisbon',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value);
  return lisbonDate(timestamp) === lisbonDate(now);
}
