import {
  candidateProfileSchema,
  legacyToCandidate,
  parseProfile,
  type CvContent,
  type CvExplanation,
  type Details,
  type Project,
  type Skill,
} from '@jobfinder/shared';
import {
  ENTRY_CATEGORY_LABELS,
  PROJECT_CATEGORY_LABELS,
  PROFILE_VERSION,
  createId,
  type CandidateProfile as CandidateProfileType,
  type CvEntry,
} from '@jobfinder/shared';

export type CvBuildOptions = {
  method?: CvExplanation['method'];
  model?: string;
  projectOrder?: string[];
  headlineId?: string;
  summaryId?: string;
  notes?: string[];
};

const categoryWeight = {
  professional_employment: 6,
  internship: 5,
  freelance: 4,
  homelab: 3,
  open_source: 3,
  personal_project: 2,
  academic_project: 2,
} as const;

function tagScore(tags: string[], details: Pick<Details, 'role' | 'skills'>): number {
  return (details.role && tags.includes(details.role) ? 4 : 0) + details.skills.filter((s) => tags.includes(s)).length;
}

function rankTags<T extends { tags: string[] }>(items: T[], details: Pick<Details, 'role' | 'skills'>): T[] {
  return items
    .map((item, index) => ({ item, index, score: tagScore(item.tags, details) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}

function chooseHeadline(profile: CandidateProfileType, details: Pick<Details, 'role' | 'skills'>, key?: string, forced?: string) {
  if (forced) {
    const selected = profile.headlines.find((h) => h.id === forced);
    if (selected && selected.target === key) return selected;
    if (selected && !selected.target) return selected;
  }
  const targeted = key ? profile.headlines.find((h) => h.target === key) : undefined;
  const untargeted = profile.headlines.filter((h) => !h.target);
  return targeted ?? rankTags(untargeted, details)[0];
}

function chooseSummary(profile: CandidateProfileType, details: Pick<Details, 'role' | 'skills'>, key?: string, forced?: string) {
  if (forced) {
    const selected = profile.summaries.find((s) => s.id === forced);
    if (selected && selected.target === key) return selected;
    if (selected && !selected.target) return selected;
  }
  const targeted = key ? profile.summaries.find((s) => s.target === key) : undefined;
  const untargeted = profile.summaries.filter((s) => !s.target);
  return targeted ?? rankTags(untargeted, details)[0];
}

export function eligibleProjects(profile: CandidateProfileType): Project[] {
  return profile.projects.filter((p) => p.includeInCv && p.visibility === 'public');
}

function rankedProjects(profile: CandidateProfileType, details: Pick<Details, 'role' | 'skills'>, order?: string[]) {
  const eligible = eligibleProjects(profile);
  if (order?.length) {
    const byId = new Map(eligible.map((p) => [p.id, p]));
    const chosen: typeof eligible = [];
    for (const id of order) {
      const project = byId.get(id);
      if (project && !chosen.includes(project)) chosen.push(project);
    }
    if (chosen.length) {
      const ranked = rankTags(
        eligible.filter((p) => !chosen.includes(p)),
        details,
      );
      return [...chosen, ...ranked];
    }
  }
  return rankTags(eligible, details);
}

function periodOf(start?: string, end?: string, current?: boolean): string | undefined {
  if (!start && !end && !current) return undefined;
  if (start && (end || current)) return `${start} - ${current ? 'present' : end}`;
  if (start) return start;
  if (current) return 'present';
  return end;
}

function projectEntry(project: Project): CvEntry {
  const bullets = project.bullets.map((b) => b.text);
  const fallback = !bullets.length && project.summary ? [project.summary] : [];
  return {
    id: project.id,
    source: 'project',
    category: PROJECT_CATEGORY_LABELS[project.category],
    title: project.name,
    ...(project.status ? { period: project.status } : {}),
    stack: project.technologies.join(' · '),
    bullets: [...bullets, ...fallback].slice(0, 6),
    ...(project.repo ? { link: project.repo } : {}),
  };
}

function experienceEntry(exp: CandidateProfileType['experience'][number]): CvEntry {
  const bullets = exp.bullets.map((b) => b.text);
  const fallback =
    !bullets.length && exp.description
      ? [exp.description]
      : !bullets.length && exp.responsibilities.length
        ? exp.responsibilities.slice(0, 3)
        : [];
  const period = periodOf(exp.start, exp.end, exp.current);
  return {
    id: exp.id,
    source: 'experience',
    category: ENTRY_CATEGORY_LABELS[exp.category],
    title: exp.title,
    ...(exp.organization ? { organization: exp.organization } : {}),
    ...(period ? { period } : {}),
    stack: exp.technologies.join(' · '),
    bullets: [...bullets, ...fallback].slice(0, 6),
    ...(exp.links[0] ? { link: exp.links[0] } : {}),
  };
}

function sortGroups(profile: CandidateProfileType, details: Pick<Details, 'role' | 'skills'>) {
  const groups = new Map<string, Skill[]>();
  for (const skill of profile.skills.filter((s) => s.includeInCv)) {
    const list = groups.get(skill.category) ?? [];
    list.push(skill);
    groups.set(skill.category, list);
  }
  return [...groups.entries()]
    .map(([label, skills], index) => {
      const ranked = rankTags(skills, details);
      return {
        label,
        skills: ranked,
        index,
        score: Math.max(...ranked.map((s) => tagScore(s.tags, details))),
      };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((group, index) => ({
      id: `group-${index + 1}`,
      label: group.label,
      text: group.skills.map((s) => s.name).join(', '),
    }));
}

function educationRows(profile: CandidateProfileType) {
  return profile.education.slice(0, 6).map((e) => {
    const dates = e.status === 'in_progress' && !e.end ? (e.start ? `${e.start} - present` : 'present') : periodOf(e.start, e.end, false);
    const extra = [e.status === 'expected' ? 'Expected' : e.status === 'in_progress' ? 'In progress' : '', e.notes ?? '']
      .filter(Boolean)
      .join(' · ');
    return {
      id: e.id,
      degree: e.degree,
      ...(e.institution ? { institution: e.institution } : {}),
      ...(dates || extra ? { dates: [dates, extra].filter(Boolean).join(' · ') } : {}),
    };
  });
}

function languageRows(profile: CandidateProfileType) {
  return profile.languages.slice(0, 8).map((l) => {
    const extra = [l.level, l.certification ? `(${l.certification})` : '', l.selfAssessment ? '(self-assessed)' : '']
      .filter(Boolean)
      .join(' ');
    return { id: l.id, name: l.language, ...(extra ? { level: extra } : {}) };
  });
}

const TECH_LABELS: Record<string, string> = {
  ACTIVE_DIRECTORY: 'Active Directory',
  ANSIBLE: 'Ansible',
  APACHE: 'Apache',
  AWS: 'AWS',
  AZURE: 'Azure',
  BASH: 'Bash',
  CI_CD: 'CI/CD',
  CISCO: 'Cisco',
  CPP: 'C++',
  CSHARP: 'C#',
  DATADOG: 'Datadog',
  DHCP: 'DHCP',
  DNS: 'DNS',
  DOCKER: 'Docker',
  DOTNET: '.NET',
  ELASTIC_STACK: 'Elastic Stack',
  GCP: 'GCP',
  GIT: 'Git',
  GO: 'Go',
  GRAFANA: 'Grafana',
  IIS: 'IIS',
  ITIL: 'ITIL',
  JAVA: 'Java',
  JAVASCRIPT: 'JavaScript',
  KUBERNETES: 'Kubernetes',
  LINUX: 'Linux',
  MACOS: 'macOS',
  MICROSOFT_365: 'Microsoft 365',
  MONGODB: 'MongoDB',
  MYSQL: 'MySQL',
  NAGIOS: 'Nagios',
  NGINX: 'NGINX',
  NODEJS: 'Node.js',
  ORACLE_DATABASE: 'Oracle Database',
  PALO_ALTO: 'Palo Alto',
  PHP: 'PHP',
  POSTGRESQL: 'PostgreSQL',
  POWERSHELL: 'PowerShell',
  PROMETHEUS: 'Prometheus',
  PUPPET: 'Puppet',
  PYTHON: 'Python',
  REACT: 'React',
  REDIS: 'Redis',
  ROUTING_SWITCHING: 'Routing/switching',
  RUBY: 'Ruby',
  SAP: 'SAP',
  SERVICENOW: 'ServiceNow',
  SPLUNK: 'Splunk',
  SQL: 'SQL',
  SQL_SERVER: 'SQL Server',
  TCP_IP: 'TCP/IP',
  TERRAFORM: 'Terraform',
  TYPESCRIPT: 'TypeScript',
  UNIX: 'Unix',
  VIRTUALIZATION: 'Virtualization',
  VLAN: 'VLAN',
  VPN: 'VPN',
  VUE: 'Vue',
  WINDOWS: 'Windows',
  WINDOWS_SERVER: 'Windows Server',
  ZABBIX: 'Zabbix',
};

const ROLE_LABELS: Record<string, string> = {
  APPLICATION_SUPPORT: 'Application support',
  BACKEND_DEVELOPMENT: 'Backend development',
  CLOUD_ENGINEERING: 'Cloud engineering',
  CONSULTING: 'Consulting',
  DATA_ANALYSIS: 'Data analysis',
  DATA_ENGINEERING: 'Data engineering',
  DATABASE_ADMINISTRATION: 'Database administration',
  DEVOPS: 'DevOps',
  FRONTEND_DEVELOPMENT: 'Frontend development',
  FULLSTACK_DEVELOPMENT: 'Full-stack development',
  INFRASTRUCTURE: 'Infrastructure',
  IT_OPERATIONS: 'IT operations',
  LINUX_ADMINISTRATION: 'Linux administration',
  MOBILE_DEVELOPMENT: 'Mobile development',
  NETWORK_ENGINEERING: 'Network engineering',
  PROJECT_MANAGEMENT: 'Project management',
  QUALITY_ASSURANCE: 'Quality assurance',
  SECURITY: 'Security',
  SOFTWARE_DEVELOPMENT: 'Software development',
  SYSTEMS_ADMINISTRATION: 'Systems administration',
  TECHNICAL_SUPPORT: 'Technical support',
};

export function techLabel(code: string): string {
  return TECH_LABELS[code] ?? code.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function roleLabel(code: string): string {
  return ROLE_LABELS[code] ?? techLabel(code);
}

export function profileHash(profile: CandidateProfileType): string {
  // Node and the browser never need this in shared; callers in Node use createHash when needed.
  return JSON.stringify(profile);
}

function evidencePattern(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
}

/**
 * Checks whether the approved profile evidences a technology or role code.
 * Matching is Unicode-boundary aware, so GO does not match MongoDB and SQL does not match MySQL.
 */
export function profileEvidence(profile: CandidateProfileType, code: string): boolean {
  const terms = [...new Set([code, code.replaceAll('_', ' '), roleLabel(code)].map((value) => value.trim().toLowerCase()))]
    .filter((value) => value.length > 0);
  const patterns = terms.map(evidencePattern);
  const matches = (value: string | undefined) => {
    if (!value) return false;
    return patterns.some((pattern) => pattern.test(value));
  };
  return (
    profile.skills.some(
      (s) =>
        s.tags.includes(code as never) ||
        matches(s.name) ||
        matches(s.category) ||
        matches(s.context) ||
        matches(s.evidence),
    ) ||
    profile.projects.some(
      (p) =>
        p.tags.includes(code as never) ||
        p.technologies.some(matches) ||
        matches(p.name) ||
        matches(p.description) ||
        p.bullets.some((b) => matches(b.text)) ||
        p.features.some(matches) ||
        p.results.some(matches),
    ) ||
    profile.experience.some(
      (e) =>
        e.tags.includes(code as never) ||
        e.technologies.some(matches) ||
        e.skills.some(matches) ||
        matches(e.title) ||
        matches(e.description) ||
        e.bullets.some((b) => matches(b.text)),
    ) ||
    profile.headlines.some((h) => h.tags.includes(code as never) || matches(h.title)) ||
    profile.summaries.some((s) => s.tags.includes(code as never) || matches(s.text))
  );
}

/** Vacancy skills without approved-profile evidence, phrased for CV/carta explanations. */
export function vacancyGapMessages(
  profile: CandidateProfileType,
  details: Pick<Details, 'skills'>,
): string[] {
  return [...new Set(details.skills)]
    .filter((code) => !profileEvidence(profile, code))
    .map((code) => `${techLabel(code)}: requisito da vaga sem evidência no perfil aprovado; não foi incluído.`);
}

export function buildCvContent(
  profile: CandidateProfileType,
  details: Pick<Details, 'role' | 'skills'>,
  key?: string,
  options: CvBuildOptions = {},
): { content: CvContent; explanation: CvExplanation } {
  const method = options.method ?? 'local';
  const headline = chooseHeadline(profile, details, key, options.headlineId);
  const summary = chooseSummary(profile, details, key, options.summaryId);
  const projects = rankedProjects(profile, details, options.projectOrder);
  const experiences = profile.experience
    .filter((e) => e.includeInCv && e.visibility === 'public')
    .map((e, index) => ({ entry: e, index, score: tagScore(e.tags, details) * 5 + categoryWeight[e.category] }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ entry }) => entry);

  const selectedProjects = projects.slice(0, 4);
  const selectedExperience = experiences.slice(0, 3);
  const combined = [
    ...selectedExperience.map((e, index) => ({
      entry: experienceEntry(e),
      score: tagScore(e.tags, details) * 5 + categoryWeight[e.category],
      index: index + 1000,
    })),
    ...selectedProjects.map((p, index) => ({
      entry: projectEntry(p),
      score: tagScore(p.tags, details) * 5 + categoryWeight[p.category] + (options.projectOrder?.includes(p.id) ? 1 : 0),
      index: options.projectOrder ? options.projectOrder.indexOf(p.id) : index,
    })),
  ]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ entry }) => entry)
    .slice(0, 7);

  const content = {
    headline: headline?.title ?? '',
    summary: summary?.text ?? '',
    skills: sortGroups(profile, details),
    entries: combined,
    education: educationRows(profile),
    languages: languageRows(profile),
  };

  const gaps = vacancyGapMessages(profile, details);

  const notes = [...(options.notes ?? [])];
  if (details.role && !profileEvidence(profile, details.role)) {
    notes.push(
      `Função ${roleLabel(details.role)}: sem etiqueta correspondente no perfil; a seleção usa as competências indicadas.`,
    );
  }
  const methodText =
    method === 'local'
      ? 'Seleção local determinística a partir do perfil aprovado.'
      : method === 'groq_selection'
        ? 'Seleção de projetos feita pela Groq usando apenas códigos e identificadores; os textos continuam a ser os do perfil aprovado.'
        : 'Rascunho com redação assistida pela Groq limitada aos factos aprovados. Revê e aprova antes de usar o PDF.';
  const explanation: CvExplanation = {
    method,
    ...(options.model ? { model: options.model } : {}),
    summary:
      methodText +
      ` Foram selecionados ${selectedProjects.length} projeto(s) e ${selectedExperience.length} experiência(s); ` +
      `${gaps.length} requisito(s) da vaga sem evidência foram assinalados como lacunas.`,
    selectedProjects: selectedProjects.map((p) => p.name),
    selectedExperience: selectedExperience.map((e) => e.title),
    gaps,
    adjustments: [],
    notes,
  };
  return { content: content as CvContent, explanation };
}

export function parseProfileForCv(raw: unknown): CandidateProfileType {
  return parseProfile(raw);
}

export { candidateProfileSchema, legacyToCandidate, PROFILE_VERSION };
export { createId };
