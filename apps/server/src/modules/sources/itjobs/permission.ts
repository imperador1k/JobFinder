/**
 * The terms of ITJobs (clause 12 d) forbid collecting or storing personal data of third parties, and job
 * texts can name people. On 2026-12-10 the owner paused every request that returns real listings until
 * ITJobs says what may be processed and stored. Only the owner may change this, and only in code, so that
 * no setting can turn it on by mistake. See docs/superpowers/plans/2026-12-10-phase-1-job-ingestion.md.
 */
export const REAL_LISTINGS_PAUSED: boolean = true;

export const PAUSED_MESSAGE =
  'Real ITJobs imports are paused until ITJobs clarifies what may be processed and stored. Nothing was requested.';
