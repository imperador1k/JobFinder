import type { Listing } from '../facts/facts.ts';
import type { SOURCES } from '../facts/taxonomy.ts';

export type { Listing, Salary } from '../facts/facts.ts';
export type SourceName = (typeof SOURCES)[number];

export interface ListingBatch {
  listings: Listing[];
  /** Items without the minimum needed to save them. */
  rejected: number;
}

export interface JobSource {
  name: SourceName;
  /** Yields every current listing. Throws a SourceError when it cannot reach the end. */
  fetchAll(signal: AbortSignal): AsyncIterable<ListingBatch>;
}

export type SourceErrorKind =
  | 'authentication'
  | 'rate_limited'
  | 'unavailable'
  | 'refused'
  | 'invalid_response'
  | 'incomplete';

/** The message is shown and stored, so it is built from fixed text and numbers only: never a key, never text from the source. */
export class SourceError extends Error {
  override name = 'SourceError';
  readonly kind: SourceErrorKind;

  constructor(kind: SourceErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}
