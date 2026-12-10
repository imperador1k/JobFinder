import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Lets the API show whether the separate worker process is alive. */
export const processHeartbeats = sqliteTable('process_heartbeats', {
  name: text('name', { enum: ['worker'] }).primaryKey(),
  beatAt: integer('beat_at', { mode: 'timestamp_ms' }).notNull(),
});
