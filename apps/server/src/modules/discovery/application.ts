import type {
  ApplicationChecklistEntry,
  ApplicationChecklistId,
  ApplicationManualCheck,
  CvVersion,
  Match,
  State,
} from '@jobfinder/shared';

export type ManualChecklistTick = { item: ApplicationManualCheck; checkedAt: number };

/** Combines derived application facts with explicit manual ticks. Never changes matching. */
export function buildApplicationChecklist(input: {
  state: State;
  match: Pick<Match, 'status' | 'exclusions'>;
  closedAt?: number | null;
  versions: readonly Pick<CvVersion, 'status'>[];
  manualTicks: readonly ManualChecklistTick[];
}): ApplicationChecklistEntry[] {
  const entry = (
    id: ApplicationChecklistId,
    done: boolean,
    blocked: boolean,
    manual: boolean,
    updatedAt: number | null,
  ): ApplicationChecklistEntry => ({ id, done, blocked, manual, updatedAt });
  const tick = (item: ApplicationManualCheck) => input.manualTicks.find((tick) => tick.item === item);
  const blocked = Boolean(input.closedAt) || input.match.exclusions.length > 0;
  // Only a confirmed compatible evaluation marks the derived conditions item done.
  // Stretch, review_required, incomplete and not_recommended stay unchecked, not blocked.
  const conditionsConfirmed =
    !blocked && (input.match.status === 'recommended' || input.match.status === 'good_match');
  const manualEntry = (item: ApplicationManualCheck) => {
    const found = tick(item);
    return entry(item, Boolean(found), false, true, found?.checkedAt ?? null);
  };
  return [
    entry('conditions', conditionsConfirmed, blocked, false, null),
    manualEntry('listing_reviewed'),
    entry('cv', input.versions.some((version) => version.status === 'approved'), false, false, null),
    manualEntry('documents_ready'),
    entry('applied', input.state === 'applied', false, false, null),
  ];
}
