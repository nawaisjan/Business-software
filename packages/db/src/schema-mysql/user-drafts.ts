// GENERATED from src/schema/user-drafts.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, mediumtext, bigint, uniqueIndex } from "drizzle-orm/mysql-core";
import { id, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { users } from "./users";

/**
 * Unsaved work on Sale / POS / Purchase (the open cart), one row per business + user, so a
 * bill survives an app restart or power cut and the next cashier never sees someone else's
 * (plans/research/drafts.md). `data` is the JSON of the screen draft store; `version` lets a
 * newer app discard drafts in an older shape. Device-local working state: overwritten in
 * place (not a ledger) and never synced.
 */
export const userDrafts = mysqlTable(
  "user_drafts",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    userId: foreignId("user_id")
      .notNull()
      .references(() => users.id),
    version: bigint("version", { mode: "number" }).notNull(),
    data: mediumtext("data").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => ({
    onePerUser: uniqueIndex("user_drafts_business_user_idx").on(t.businessId, t.userId),
  }),
);

export type UserDraft = typeof userDrafts.$inferSelect;
