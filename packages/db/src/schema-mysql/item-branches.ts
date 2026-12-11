// GENERATED from src/schema/item-branches.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, bigint, boolean, uniqueIndex, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { items } from "./items";
import { branches } from "./branches";

/**
 * What one branch does differently with an item (plans/research/branches.md, B2): whether it sells
 * it at all, and its own price. No row = the item's defaults: sold there when `items.all_branches`,
 * at the item's own price. One row per item and branch; its id is derived from the two
 * (core/lib/fixed-id.ts), so two tills writing it offline write the same row. Never deleted.
 */
export const itemBranches = mysqlTable(
  "item_branches",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    branchId: foreignId("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Whether this branch sells the item (shows it on its tills and lets them sell it). */
    sold: boolean("sold").notNull(),
    /** This branch's price in paisa; NULL = the item's own price. Packs follow it (factor × price). */
    salePrice: bigint("sale_price", { mode: "number" }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    itemBranchIdx: uniqueIndex("item_branches_item_branch_idx").on(t.itemId, t.branchId),
    branchIdx: index("item_branches_branch_idx").on(t.branchId),
  }),
);

export type ItemBranch = typeof itemBranches.$inferSelect;
export type NewItemBranch = typeof itemBranches.$inferInsert;
