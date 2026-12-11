import { sqliteTable, integer } from "drizzle-orm/sqlite-core";

/**
 * Desktop-only, one row (id 1): how far this device has pulled the server's change log
 * (plans/research/sync-engine.md). The outbox triggers stamp each write with it (`seen_seq`).
 * Never synced, and not in the MariaDB schema.
 */
export const syncState = sqliteTable("sync_state", {
  id: integer("id").primaryKey(),
  /** The last server change applied here. */
  pulledSeq: integer("pulled_seq").notNull().default(0),
});
