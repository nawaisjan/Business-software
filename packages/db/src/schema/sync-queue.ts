import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt } from "./_helpers";
import { SYNC_STATUSES } from "@business-suite/types";

/**
 * Desktop-only local table — never synced itself. Every write to a syncable
 * table also inserts one row here; a background worker drains this queue to
 * POST /api/sync/push once online. Not part of the Postgres schema.
 */
export const syncQueue = sqliteTable("sync_queue", {
  id: id(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  payload: text("payload").notNull(),
  status: text("status", { enum: SYNC_STATUSES }).notNull().default("pending"),
  retries: integer("retries").notNull().default(0),
  createdAt: createdAt(),
});

export type SyncQueueEntry = typeof syncQueue.$inferSelect;
export type NewSyncQueueEntry = typeof syncQueue.$inferInsert;
