import type { Details, FeedbackSignal, FeedbackSummary, Opportunity } from '@jobfinder/shared';

/**
 * Feedback signals are derived on every read from the candidate's own explicit decisions
 * (saved/applied are positive, ignored is negative). They only influence ordering and add an
 * explanation on undecided new items. They never change match status, score, coverage, exclusions
 * or unknown facts, and hard-excluded vacancies are neither learned from nor annotated.
 */

type TraitCounts = { positive: Map<string, number>; negative: Map<string, number> };

const emptyCounts = (): TraitCounts => ({ positive: new Map(), negative: new Map() });

function add(target: TraitCounts, key: string, weight: number) {
  const bucket = weight > 0 ? target.positive : target.negative;
  bucket.set(key, (bucket.get(key) ?? 0) + Math.abs(weight));
}

const preferred = (counts: TraitCounts) =>
  new Set(
    [...counts.positive.keys()].filter(
      (key) => (counts.positive.get(key) ?? 0) > (counts.negative.get(key) ?? 0),
    ),
  );

const avoided = (counts: TraitCounts) =>
  new Set(
    [...counts.negative.keys()].filter(
      (key) => (counts.negative.get(key) ?? 0) > (counts.positive.get(key) ?? 0),
    ),
  );

const withoutHardExclusions = (item: Opportunity) =>
  item.match.status !== 'excluded' && item.match.exclusions.length === 0;

const isTarget = (item: Opportunity) =>
  item.state === 'new' &&
  !item.closedAt &&
  withoutHardExclusions(item) &&
  item.match.status !== 'incomplete';

export type FeedbackResult = {
  items: Opportunity[];
  summary: FeedbackSummary;
};

export function applyFeedback(items: readonly Opportunity[]): FeedbackResult {
  const positive = items.filter(
    (item) => withoutHardExclusions(item) && (item.state === 'saved' || item.state === 'applied'),
  );
  const negative = items.filter(
    (item) => withoutHardExclusions(item) && item.state === 'ignored',
  );
  const summary: FeedbackSummary = {
    positive: positive.length,
    negative: negative.length,
    active: positive.length > 0 || negative.length > 0,
  };
  if (!summary.active) return { items: [...items], summary };

  const roles = emptyCounts();
  const skills = emptyCounts();
  const models = emptyCounts();
  const districts = emptyCounts();
  const remember = (item: Opportunity, weight: number) => {
    const details = item.details;
    if (details.role) add(roles, details.role, weight);
    for (const skill of details.skills) add(skills, skill, weight);
    if (details.model !== 'unknown') add(models, details.model, weight);
    if (details.district) add(districts, details.district, weight);
  };
  for (const item of positive) remember(item, item.state === 'applied' ? 2 : 1);
  for (const item of negative) remember(item, -1);

  const preferredRoles = preferred(roles);
  const avoidedRoles = avoided(roles);
  const preferredSkills = preferred(skills);
  const avoidedSkills = avoided(skills);
  const preferredModels = preferred(models);
  const avoidedModels = avoided(models);
  const preferredDistricts = preferred(districts);
  const avoidedDistricts = avoided(districts);

  const signalFor = (details: Details): FeedbackSignal | undefined => {
    let score = 0;
    if (details.role) {
      if (preferredRoles.has(details.role)) score += 40;
      else if (avoidedRoles.has(details.role)) score -= 40;
    }
    if (details.skills.length) {
      const liked = details.skills.filter((skill) => preferredSkills.has(skill)).length;
      const disliked = details.skills.filter((skill) => avoidedSkills.has(skill)).length;
      if (liked || disliked) score += Math.round((40 * (liked - disliked)) / details.skills.length);
    }
    if (details.model !== 'unknown') {
      if (preferredModels.has(details.model)) score += 10;
      else if (avoidedModels.has(details.model)) score -= 10;
    }
    if (details.district) {
      if (preferredDistricts.has(details.district)) score += 5;
      else if (avoidedDistricts.has(details.district)) score -= 5;
    }
    score = Math.max(-100, Math.min(100, score));
    if (score >= 15) {
      return {
        score,
        reason: 'Semelhante a vagas que guardaste ou em que te candidataste — só ajusta a ordem.',
      };
    }
    if (score <= -15) {
      return { score, reason: 'Semelhante a vagas que ignoraste — só ajusta a ordem.' };
    }
    return undefined;
  };

  return {
    items: items.map((item) => {
      if (!isTarget(item)) return item;
      const feedback = signalFor(item.details);
      return feedback ? { ...item, feedback } : item;
    }),
    summary,
  };
}
