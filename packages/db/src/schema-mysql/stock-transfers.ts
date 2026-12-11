// GENERATED from src/schema/stock-transfers.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { STOCK_TRANSFER_STATUSES } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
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
export const stockTransfers = mysqlTable(
  "stock_transfers",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    number: varchar("number", { length: 255 }).notNull(),
    date: bigint("date", { mode: "number" }).notNull(),
    fromWarehouseId: foreignId("from_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    toWarehouseId: foreignId("to_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    /** The places' branches when it was made (for lists and who may receive it). */
    fromBranchId: foreignId("from_branch_id").references(() => branches.id),
    toBranchId: foreignId("to_branch_id").references(() => branches.id),
    status: varchar("status", { length: 32, enum: STOCK_TRANSFER_STATUSES }).notNull(),
    note: varchar("note", { length: 255 }),
    /** Who sent it (a copy of the name: printed on the slip). */
    sentBy: varchar("sent_by", { length: 255 }),
    sentByName: varchar("sent_by_name", { length: 255 }),
    /** When it stopped being in transit (all received, the rest sent back or written off). */
    closedAt: bigint("closed_at", { mode: "number" }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    statusIdx: index("stock_transfers_status_idx").on(t.businessId, t.status),
    dateIdx: index("stock_transfers_date_idx").on(t.businessId, t.date),
  }),
);

/** APPEND-ONLY lines of a transfer: what was sent, in base units (the pack is a copy for display). */
export const stockTransferItems = mysqlTable(
  "stock_transfer_items",
  {
    id: id(),
    transferId: foreignId("transfer_id")
      .notNull()
      .references(() => stockTransfers.id),
    position: bigint("position", { mode: "number" }).notNull(),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** Base units sent. */
    qty: bigint("qty", { mode: "number" }).notNull(),
    /** The pack it was entered in ("Carton") and its size, or null and 1. */
    unitName: varchar("unit_name", { length: 255 }),
    unitFactor: bigint("unit_factor", { mode: "number" }).notNull().default(1),
  },
  (t) => ({
    transferIdx: index("stock_transfer_items_transfer_idx").on(t.transferId),
  }),
);

export type StockTransfer = typeof stockTransfers.$inferSelect;
export type StockTransferItem = typeof stockTransferItems.$inferSelect;
