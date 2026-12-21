import {
  isPromisingForMe,
  publishedToday,
  type AnalysisSummary,
  type Opportunity,
  type Preferences,
  type ReviewSummary,
} from '@jobfinder/shared';
import { FACTS_VERSION } from '../facts/facts.ts';

type AnalysisStatus = NonNullable<Opportunity['analysis']>['status'];

/** A completed analysis is stale when it was produced by an older extractor version. */
export function isStaleAnalysis(
  status: AnalysisStatus,
  extractorVersion: number,
  factsVersion = FACTS_VERSION,
): boolean {
  return (
    extractorVersion < factsVersion &&
    (status === 'analysed' || status === 'partial' || status === 'manual_review')
  );
}

/**
 * Aggregate-only daily review summary. It never includes titles, descriptions, contacts,
 * profile fields, provider responses or raw records: counts are safe to show and serialize.
 */
export function summarizeReview(
  items: readonly Opportunity[],
  preferences: Preferences,
  analysis: AnalysisSummary,
  now: number,
): ReviewSummary {
  let activeNew = 0;
  let newToday = 0;
  let recommended = 0;
  let goodMatch = 0;
  let promising = 0;
  let reviewRequired = 0;
  let incomplete = 0;
  let staleAnalyses = 0;

  for (const item of items) {
    if (item.analysis?.stale) staleAnalyses++;
    if (item.state !== 'new' || item.closedAt || item.match.status === 'excluded') continue;
    activeNew++;
    if (publishedToday(item, now)) newToday++;
    if (item.match.status === 'recommended') recommended++;
    else if (item.match.status === 'good_match') goodMatch++;
    else if (item.match.status === 'review_required') reviewRequired++;
    else if (item.match.status === 'incomplete') incomplete++;
    if (isPromisingForMe(item, preferences)) promising++;
  }

  const queueTotal = analysis.pending + analysis.processing + analysis.retryScheduled;
  return {
    activeNew,
    newToday,
    recommended,
    goodMatch,
    confirmed: recommended + goodMatch,
    promising,
    reviewRequired,
    incomplete,
    staleAnalyses,
    queue: {
      pending: analysis.pending,
      processing: analysis.processing,
      retryScheduled: analysis.retryScheduled,
      total: queueTotal,
    },
    failedAnalyses: analysis.failed,
    unavailableAnalyses: analysis.unavailable,
    manualReview: analysis.manualReview,
  };
}
