import { sqliteTable, text, integer, uniqueIndex } from "drizzle-orm/sqlite-core";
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
export const userDrafts = sqliteTable(
  "user_drafts",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    userId: foreignId("user_id")
      .notNull()
      .references(() => users.id),
    version: integer("version").notNull(),
    data: text("data").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => ({
    onePerUser: uniqueIndex("user_drafts_business_user_idx").on(t.businessId, t.userId),
  }),
);

export type UserDraft = typeof userDrafts.$inferSelect;
