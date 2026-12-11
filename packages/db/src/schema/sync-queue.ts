import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

/**
 * The outbox (desktop-only, never synced, not in the MariaDB schema). SQLite triggers add a row
 * for every insert and update of a synced table, in the same transaction as the write
 * (sync-triggers.ts), with the data the write produced. The sync engine replays them in `seq`
 * order — the exact write order, so a bill always goes before its lines and every batch is
 * consistent wherever it's cut — then deletes what the server accepted.
 * plans/research/sync-ready-data.md, plans/research/sync-engine.md.
 */
export const syncQueue = sqliteTable("sync_queue", {
  /** Local write order. A counter is right here: these rows never leave the device. */
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  tableName: text("table_name").notNull(),
  rowId: text("row_id").notNull(),
  op: text("op", { enum: ["insert", "update"] }).notNull(),
  /** For updates: JSON array of the changed column names (for per-field merging). */
  changed: text("changed"),
  /**
   * JSON of what the write produced: the whole row for an insert, the changed columns plus the
   * edit stamps for an update. Blobs as hex.
   */
  data: text("data").notNull(),
  /** The last server change this device had pulled when the write happened (for conflict checks). */
  seenSeq: integer("seen_seq").notNull(),
  createdAt: integer("created_at").notNull(),
});

export type SyncQueueEntry = typeof syncQueue.$inferSelect;
