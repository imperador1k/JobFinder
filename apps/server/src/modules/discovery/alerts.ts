import { lstat, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import PostalMime from 'postal-mime';
import type { Logger } from 'pino';
import { emptyDetails, references } from '@jobfinder/shared';
import { writeTransaction, type Database } from '../../database/client.ts';
import { insert } from './store.ts';

export const MAX_ALERT_BYTES = 2_000_000;
export const MAX_ALERT_FILES_PER_TICK = 20;

export interface AlertFolderSummary {
  files: number;
  links: number;
  added: number;
  failed: number;
}

function isMissingDir(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/**
 * Processes local `.eml` alert files dropped into `DATA_DIR/alerts/`, extracts only
 * supported vacancy links, inserts controlled references, and deletes the original files
 * so email content is never retained on disk or logged.
 */
export async function processAlertFolder(
  db: Database,
  dataDir: string,
  now: () => number,
  logger?: Logger,
  signal?: AbortSignal,
): Promise<AlertFolderSummary> {
  const alertsDir = join(dataDir, 'alerts');
  let entries;
  try {
    entries = await readdir(alertsDir, { withFileTypes: true });
  } catch (error) {
    if (isMissingDir(error)) return { files: 0, links: 0, added: 0, failed: 0 };
    throw error;
  }

  const names = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.toLowerCase().endsWith('.eml'))
    .map((entry) => entry.name)
    .sort()
    .slice(0, MAX_ALERT_FILES_PER_TICK);

  let files = 0;
  let links = 0;
  let added = 0;
  let failed = 0;

  for (const name of names) {
    if (signal?.aborted) break;
    const filePath = join(alertsDir, name);
    let stats;
    try {
      stats = await lstat(filePath);
    } catch {
      continue;
    }
    if (!stats.isFile()) continue;
    files += 1;

    if (stats.size > MAX_ALERT_BYTES) {
      failed += 1;
      logger?.warn({ reason: 'oversized' }, 'Alert file skipped and discarded');
      await unlink(filePath).catch(() => undefined);
      continue;
    }

    try {
      const buffer = await readFile(filePath);
      const mail = await PostalMime.parse(buffer);
      // Never render mail HTML or fetch images and redirects.
      const refs = references([mail.text, mail.html].join('\n'));
      links += refs.length;
      if (refs.length > 0) {
        const leads = refs.map((r) => ({ ...r, details: emptyDetails, published: null }));
        added += writeTransaction(db, () => insert(db, leads, now()));
      }
      await unlink(filePath);
    } catch {
      failed += 1;
      logger?.warn({ reason: 'parse_failed' }, 'Alert file discarded after error');
      await unlink(filePath).catch(() => undefined);
    }
  }

  return { files, links, added, failed };
}
