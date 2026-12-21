import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";

/**
 * Desktop-only, one row (id 1): how far this device has pulled the server's change log
 * (plans/research/sync-engine.md). The outbox triggers stamp each write with it (`seen_seq`).
 * Never synced, and not in the MariaDB schema.
 */
export const syncState = sqliteTable("sync_state", {
  id: integer("id").primaryKey(),
  /** The last server change applied here. */
  pulledSeq: integer("pulled_seq").notNull().default(0),
  /** That change's row: the server checks it still has it, so a server put back from an older backup is noticed. */
  pulledRowId: text("pulled_row_id"),
  /**
   * Whether writes go into the outbox: from when the shop goes online (queueWholeShop) or this till
   * joins it. Off, nothing would ever send them. A till that is online with this off isn't
   * missing anything: its next sync queues the whole shop first.
   */
  queueing: integer("queueing", { mode: "boolean" }).notNull().default(false),
});
