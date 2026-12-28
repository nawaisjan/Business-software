// GENERATED from src/schema/item-batches.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { items } from "./items";

/**
 * A batch (lot) of an item, as printed on the box: its number and expiry (plans/research/batches-and-expiry.md).
 * Only for items with `hasBatch`, in shops with `trackBatches`. Stock per batch = SUM(stock_ledger.change_qty)
 * of its rows; an item's stock without a batch is shown as "No batch". The id is fixed from (item, number,
 * expiry), so two tills that enter the same batch offline make the same row. Never deleted; `stoppedAt`
 * stops a batch from being sold (a recall).
 */
export const itemBatches = mysqlTable(
  "item_batches",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** As printed on the box, trimmed. */
    batchNo: varchar("batch_no", { length: 255 }).notNull(),
    /** The day it expires (local midnight, ms); a month-only expiry (MM/YY) is that month's last day. NULL: none. */
    expiresOn: bigint("expires_on", { mode: "number" }),
    manufacturedOn: bigint("manufactured_on", { mode: "number" }),
    /** Set when the owner stopped selling this batch (a recall); NULL: sellable. */
    stoppedAt: bigint("stopped_at", { mode: "number" }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    itemIdx: index("item_batches_item_idx").on(t.itemId),
  }),
);

export type ItemBatch = typeof itemBatches.$inferSelect;
export type NewItemBatch = typeof itemBatches.$inferInsert;
