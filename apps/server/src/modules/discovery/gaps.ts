import {
  HARD_EXCLUSION_CATEGORIES,
  skillGapsSummarySchema,
  type CandidateMatchingEvidence,
  type HardExclusionCategory,
  type Opportunity,
  type Preferences,
  type SkillGapsSummary,
} from '@jobfinder/shared';
import { techLabel } from '../cv/content.ts';

export const LEARNABLE_GAP_LIMIT = 20;

const EXCLUSION_CATEGORY: Record<string, HardExclusionCategory> = {
  'Função sénior ou de liderança': 'SENIORITY',
  'Exige quatro ou mais anos de experiência profissional': 'EXPERIENCE',
  'Não admite finalistas. Verificar data de entrada': 'FINALISTS',
  'Turnos rotativos obrigatórios': 'SCHEDULE',
  'Trabalho noturno obrigatório': 'SCHEDULE',
  'Prevenção regular obrigatória': 'SCHEDULE',
  'Regime fora das preferências': 'WORK_MODEL',
  'Não permite trabalhar a partir de Portugal': 'LOCATION',
  'Distrito fora da área pretendida': 'LOCATION',
  'Trabalho não remunerado': 'UNPAID',
  'Abaixo do mínimo aplicável confirmado': 'PAY',
};

function isRelevant(item: Opportunity, preferences: Preferences): boolean {
  return (
    !item.closedAt &&
    item.state !== 'ignored' &&
    item.match.status !== 'excluded' &&
    item.match.exclusions.length === 0 &&
    item.details.role !== null &&
    preferences.roles.includes(item.details.role)
  );
}

/**
 * Aggregate-only learning plan derived on every read from stored controlled codes.
 * Hard-excluded, closed, ignored and non-preferred-role opportunities never contribute
 * learnable skill gaps; confirmed exclusions are reported separately. It never changes
 * matching, ranking or stored data and contains no titles, descriptions or profile fields.
 */
export function summarizeSkillGaps(
  items: readonly Opportunity[],
  preferences: Preferences,
  evidence?: CandidateMatchingEvidence,
): SkillGapsSummary {
  const relevant = items.filter((item) => isRelevant(item, preferences));
  const excluded = items.filter(
    (item) => item.match.status === 'excluded' || item.match.exclusions.length > 0,
  );
  const categoryCounts = new Map<HardExclusionCategory, number>();
  for (const item of excluded) {
    const categories = new Set<HardExclusionCategory>(
      item.match.exclusions.length
        ? item.match.exclusions.map((reason) => EXCLUSION_CATEGORY[reason] ?? 'OTHER')
        : ['OTHER'],
    );
    for (const category of categories) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
    }
  }
  const hardExclusions = {
    opportunities: excluded.length,
    categories: HARD_EXCLUSION_CATEGORIES.filter((category) => categoryCounts.has(category)).map(
      (category) => ({
        category,
        opportunities: categoryCounts.get(category)!,
      }),
    ),
  };
  if (!evidence) {
    return skillGapsSummarySchema.parse({
      profileAvailable: false,
      considered: relevant.length,
      withGaps: 0,
      learnable: [],
      hardExclusions,
    });
  }

  const evidenced = new Set<string>([...evidence.skills, ...evidence.projectSkills]);
  const counts = new Map<string, number>();
  let withGaps = 0;
  for (const item of relevant) {
    const gaps = [...new Set(item.details.skills)].filter((skill) => !evidenced.has(skill));
    if (!gaps.length) continue;
    withGaps++;
    for (const skill of gaps) counts.set(skill, (counts.get(skill) ?? 0) + 1);
  }
  const learnable = [...counts.entries()]
    .sort(([a, countA], [b, countB]) => countB - countA || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, LEARNABLE_GAP_LIMIT)
    .map(([skill, opportunities]) => {
      const label = techLabel(skill);
      return {
        skill,
        label,
        topic: `Estudar e praticar ${label}`,
        opportunities,
        share: Math.round((opportunities * 100) / relevant.length),
      };
    });
  return skillGapsSummarySchema.parse({
    profileAvailable: true,
    considered: relevant.length,
    withGaps,
    learnable,
    hardExclusions,
  });
}
