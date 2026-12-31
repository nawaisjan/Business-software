import { integer, sqliteTable, text, index } from "drizzle-orm/sqlite-core";
import { STOCK_TRANSFER_STATUSES } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { items } from "./items";

/**
 * A stock transfer document, TR-A-000001 (plans/research/branches.md, B3): goods moving from one
 * stock place to another. The stock itself moves in stock_ledger (refType "stock_transfer", refId
 * = this id): between branches it goes through the business's transit place, so it counts in the
 * business's stock but in neither branch's until received. Never deleted: cancelled is a status.
 */
export const stockTransfers = sqliteTable(
  "stock_transfers",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    number: text("number").notNull(),
    date: integer("date").notNull(),
    fromWarehouseId: foreignId("from_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    toWarehouseId: foreignId("to_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    /** The places' branches when it was made (for lists and who may receive it). */
    fromBranchId: foreignId("from_branch_id").references(() => branches.id),
    toBranchId: foreignId("to_branch_id").references(() => branches.id),
    status: text("status", { enum: STOCK_TRANSFER_STATUSES }).notNull(),
    note: text("note"),
    /** Who sent it (a copy of the name: printed on the slip). */
    sentBy: text("sent_by"),
    sentByName: text("sent_by_name"),
    /** When it stopped being in transit (all received, the rest sent back or written off). */
    closedAt: integer("closed_at"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    statusIdx: index("stock_transfers_status_idx").on(t.businessId, t.status),
    dateIdx: index("stock_transfers_date_idx").on(t.businessId, t.date),
  }),
);

/** APPEND-ONLY lines of a transfer: what was sent, in base units (the pack is a copy for display). */
export const stockTransferItems = sqliteTable(
  "stock_transfer_items",
  {
    id: id(),
    transferId: foreignId("transfer_id")
      .notNull()
      .references(() => stockTransfers.id),
    position: integer("position").notNull(),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** Base units sent. */
    qty: quantity("qty").notNull(),
    /** The pack it was entered in ("Carton") and its size, or null and 1. */
    unitName: text("unit_name"),
    unitFactor: quantity("unit_factor").notNull().default(1),
  },
  (t) => ({
    transferIdx: index("stock_transfer_items_transfer_idx").on(t.transferId),
  }),
);

export type StockTransfer = typeof stockTransfers.$inferSelect;
export type StockTransferItem = typeof stockTransferItems.$inferSelect;
