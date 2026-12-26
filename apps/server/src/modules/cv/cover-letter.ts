import type {
  CandidateProfile,
  CoverLetterDraft,
  EntryCategory,
  Opportunity,
  ProjectCategory,
} from '@jobfinder/shared';
import { profileEvidence, techLabel } from './content.ts';

const ROLE_PT: Record<string, string> = {
  APPLICATION_SUPPORT: 'Suporte aplicacional',
  BACKEND_DEVELOPMENT: 'Desenvolvimento backend',
  CLOUD_ENGINEERING: 'Cloud',
  CONSULTING: 'Consultoria',
  DATA_ANALYSIS: 'Análise de dados',
  DATA_ENGINEERING: 'Engenharia de dados',
  DATABASE_ADMINISTRATION: 'Administração de bases de dados',
  DEVOPS: 'DevOps',
  FRONTEND_DEVELOPMENT: 'Desenvolvimento frontend',
  FULLSTACK_DEVELOPMENT: 'Desenvolvimento full-stack',
  INFRASTRUCTURE: 'Infraestrutura',
  IT_OPERATIONS: 'Operações de TI',
  LINUX_ADMINISTRATION: 'Administração Linux',
  MOBILE_DEVELOPMENT: 'Desenvolvimento móvel',
  NETWORK_ENGINEERING: 'Engenharia de redes',
  PROJECT_MANAGEMENT: 'Gestão de projetos',
  QUALITY_ASSURANCE: 'Garantia de qualidade',
  SECURITY: 'Segurança',
  SOFTWARE_DEVELOPMENT: 'Desenvolvimento de software',
  SYSTEMS_ADMINISTRATION: 'Administração de sistemas',
  TECHNICAL_SUPPORT: 'Suporte técnico',
};

const PROJECT_CATEGORY_PT: Record<ProjectCategory, string> = {
  personal_project: 'projeto pessoal',
  academic_project: 'projeto académico',
  homelab: 'homelab',
  freelance: 'projeto para cliente',
  open_source: 'projeto open source',
};

const ENTRY_CATEGORY_PT: Record<EntryCategory, string> = {
  professional_employment: 'experiência profissional',
  internship: 'estágio',
  freelance: 'trabalho freelance',
  personal_project: 'projeto pessoal',
  academic_project: 'projeto académico',
  homelab: 'homelab',
  open_source: 'contribuição open source',
};

const roleLabelPt = (code: string) => ROLE_PT[code] ?? code.replaceAll('_', ' ').toLowerCase();

const joinPt = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;

type CandidateEntry = {
  kind: 'project' | 'experience';
  name: string;
  category: string;
  matched: string[];
  score: number;
  index: number;
};

function relevantEntries(
  profile: CandidateProfile,
  role: string,
  skillCodes: string[],
): CandidateEntry[] {
  const entries: CandidateEntry[] = [];
  profile.projects.forEach((project, index) => {
    if (!project.includeInCv || project.visibility !== 'public') return;
    const matched = skillCodes.filter((code) => project.tags.includes(code as never));
    if (!matched.length) return;
    const score = matched.length * 2 + (project.tags.includes(role as never) ? 1 : 0);
    entries.push({
      kind: 'project',
      name: project.name,
      category: PROJECT_CATEGORY_PT[project.category],
      matched,
      score,
      index,
    });
  });
  profile.experience.forEach((experience, index) => {
    if (!experience.includeInCv || experience.visibility !== 'public') return;
    const matched = skillCodes.filter((code) => experience.tags.includes(code as never));
    if (!matched.length) return;
    const score = matched.length * 2 + (experience.tags.includes(role as never) ? 1 : 0);
    entries.push({
      kind: 'experience',
      name: experience.title,
      category: ENTRY_CATEGORY_PT[experience.category],
      matched,
      score,
      index: index + 1000,
    });
  });
  return entries.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, 3);
}

function educationLines(profile: CandidateProfile): string[] {
  return profile.education
    .filter((entry) => entry.status)
    .slice(0, 2)
    .map((entry) => {
      const place = entry.institution ? ` (${entry.institution})` : '';
      if (entry.status === 'completed') return `Concluí ${entry.degree}${place}.`;
      if (entry.status === 'in_progress') return `Encontro-me a frequentar ${entry.degree}${place}.`;
      return `Tenho conclusão prevista de ${entry.degree}${place}.`;
    });
}

/**
 * Deterministic Portuguese draft grounded only in controlled vacancy facts and the approved profile.
 * It never cites private/non-CV entries, never asserts unevidenced skills and embeds no contact details.
 */
export function buildCoverLetter(
  profile: CandidateProfile,
  item: Pick<Opportunity, 'source' | 'id' | 'details'>,
): CoverLetterDraft | null {
  const role = item.details.role;
  if (!role) return null;
  const rolePt = roleLabelPt(role);
  const skills = [...new Set(item.details.skills)];
  // Evidence comes only from entries that the approved CV would show: no private or non-CV items.
  const cvProfile: CandidateProfile = {
    ...profile,
    skills: profile.skills.filter((skill) => skill.includeInCv),
    projects: profile.projects.filter((project) => project.includeInCv && project.visibility === 'public'),
    experience: profile.experience.filter((entry) => entry.includeInCv && entry.visibility === 'public'),
  };
  const evidencedCodes = skills.filter((code) => profileEvidence(cvProfile, code));
  const evidencedSkills = evidencedCodes.map(techLabel);
  const gaps = skills
    .filter((code) => !evidencedCodes.includes(code))
    .map((code) => `${techLabel(code)}: requisito da vaga sem evidência no perfil público/CV; não afirmado na carta.`);
  const paragraphs: string[] = [];
  if (evidencedSkills.length) {
    paragraphs.push(`O meu perfil aprovado inclui competências em ${joinPt(evidencedSkills)}.`);
  } else {
    paragraphs.push('O meu currículo detalha as competências e os projetos que desenvolvi.');
  }
  for (const entry of relevantEntries(profile, role, evidencedCodes)) {
    const skillText = joinPt(entry.matched.map(techLabel));
    if (entry.kind === 'project') {
      paragraphs.push(`No ${entry.category} «${entry.name}», trabalhei com ${skillText}.`);
    } else {
      paragraphs.push(`Em «${entry.name}» (${entry.category}), trabalhei com ${skillText}.`);
    }
  }
  paragraphs.push(...educationLines(profile));
  const signature = (profile.personal.displayName ?? profile.personal.fullName).trim();
  const body = [
    'Exmos. Senhores,',
    '',
    `Manifesto o meu interesse na função de ${rolePt} divulgada em ${item.source} (referência ${item.id}).`,
    '',
    ...paragraphs.flatMap((paragraph) => [paragraph, '']),
    'Fico disponível para prestar qualquer esclarecimento adicional e agradeço a vossa atenção.',
    '',
    'Com os melhores cumprimentos,',
    signature,
  ].join('\n');
  return {
    subject: `Candidatura — ${rolePt} (${item.source} #${item.id})`,
    body,
    evidencedSkills,
    gaps,
  };
}
