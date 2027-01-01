import { z } from "zod";
import { deleteReasonSchema } from "./delete.schema";
import { batchInputSchema } from "./batch.schema";
import { STOCK_ADJUSTMENT_REASONS, STOCK_ADJUSTMENT_REASONS_BY_DIRECTION, type StockLedgerReason } from "@business-suite/types";
import { lineQuantity, stockQuantity } from "./quantity";

/** A stock transfer (inventory/stock-transfers.ts): one or more items from one place to another. */
export const createTransferSchema = z
  .object({
    fromWarehouseId: z.string().min(1, "Choose where the stock comes from"),
    toWarehouseId: z.string().min(1, "Choose where the stock goes"),
    date: z.number().int().positive(),
    note: z.string().trim().max(200).optional(),
    lines: z
      .array(
        z.object({
          itemId: z.string().min(1),
          /** Base units. */
          qty: lineQuantity,
          /** The pack it was entered in (qty is still in base units). */
          packingId: z.string().min(1).optional(),
        }),
      )
      .min(1, "Add at least one item")
      .max(500),
  })
  .refine((input) => input.fromWarehouseId !== input.toWarehouseId, {
    message: "Choose two different places",
    path: ["toWarehouseId"],
  })
  .refine((input) => new Set(input.lines.map((l) => l.itemId)).size === input.lines.length, {
    message: "Each item can be on the transfer once. Change its quantity instead.",
    path: ["lines"],
  });
export type CreateTransferInput = z.input<typeof createTransferSchema>;

/** Taking in (part of) a transfer: per item, what arrived fine and what arrived broken. */
export const receiveTransferSchema = z
  .object({
    id: z.string().min(1),
    date: z.number().int().positive(),
    lines: z.array(z.object({ itemId: z.string().min(1), received: stockQuantity(), broken: stockQuantity() })).min(1),
  })
  .refine((input) => input.lines.some((l) => l.received + l.broken > 0), {
    message: "Enter what arrived",
    path: ["lines"],
  })
  .refine((input) => new Set(input.lines.map((l) => l.itemId)).size === input.lines.length, {
    message: "Each item can be received once at a time.",
    path: ["lines"],
  });
export type ReceiveTransferInput = z.input<typeof receiveTransferSchema>;

/**
 * Closing what is still on the way: "return" sends it back to where it came from (for a transfer
 * inside one branch, the whole transfer: it is cancelled), "lost" writes it off.
 */
export const closeTransferSchema = z.object({
  id: z.string().min(1),
  date: z.number().int().positive(),
  mode: z.enum(["return", "lost"]),
  note: z.string().trim().max(200).optional(),
  /** Taking it back ("return") asks why, like a delete; kept with who did it. */
  why: deleteReasonSchema.optional(),
});
export type CloseTransferInput = z.input<typeof closeTransferSchema>;

export const TRANSFER_VIEWS = ["all", "in_transit", "incoming", "outgoing"] as const;
export const listTransfersSchema = z.object({
  start: z.number().int().optional(),
  /** Exclusive. */
  end: z.number().int().optional(),
  /** in_transit: anything still on the way; incoming/outgoing: to or from `branchId`. */
  view: z.enum(TRANSFER_VIEWS).default("all"),
  branchId: z.string().min(1).optional(),
  search: z.string().trim().max(100).optional(),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
});
export type ListTransfersInput = z.input<typeof listTransfersSchema>;

/** The single-item, quick-adjust counterpart to bulk-update-items.ts's spreadsheet-style adjustment. */
export const adjustItemStockSchema = z
  .object({
    itemId: z.string().min(1),
    warehouseId: z.string().min(1),
    direction: z.enum(["in", "out"]),
    qty: lineQuantity,
    /** Why (decides the account in the books); must fit the direction. */
    reason: z.enum(STOCK_ADJUSTMENT_REASONS, { message: "Choose a reason" }),
    note: z.string().trim().max(200).optional(),
    date: z.number().int().positive(),
    /** "Bring back": the deleted stock in/out this one is made again from. */
    remadeFromId: z.string().min(1).optional(),
    /** Stock in of an item with a batch: the batch, as on the box. */
    batch: batchInputSchema.nullable().optional(),
    /** Stock out of an item with a batch: which batch it comes from. */
    batchId: z.string().min(1).nullable().optional(),
  })
  .refine((input) => STOCK_ADJUSTMENT_REASONS_BY_DIRECTION[input.direction].includes(input.reason), {
    message: "This reason doesn't fit that direction",
    path: ["reason"],
  });

export type AdjustItemStockInput = z.infer<typeof adjustItemStockSchema>;

/** The kinds of stock movement the Stock tab filters by, each a set of ledger reasons. */
export const STOCK_MOVE_KINDS = {
  sales: ["sale", "sale_void", "sale_return", "sale_return_void"],
  purchases: ["purchase", "purchase_void", "purchase_return", "purchase_return_void"],
  adjustments: ["manual_adjustment", "adjustment_void", "opening_stock"],
  transfers: ["transfer_in", "transfer_out"],
} as const satisfies Record<string, readonly StockLedgerReason[]>;
export type StockMoveKind = keyof typeof STOCK_MOVE_KINDS;

/** Items → Stock (plans/research/items-and-stock.md): every stock movement in a period, newest first, a page at a time. */
export const listStockMovesSchema = z.object({
  start: z.number().int(),
  /** Exclusive. */
  end: z.number().int(),
  search: z.string().trim().max(100).optional(),
  kind: z.enum(Object.keys(STOCK_MOVE_KINDS) as [StockMoveKind, ...StockMoveKind[]]).optional(),
  warehouseId: z.string().min(1).optional(),
  /** Rows already shown (the "Show more" button asks for the next page). */
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
});
export type ListStockMovesInput = z.input<typeof listStockMovesSchema>;

/** Today's rates (plans/research/kiryana.md K1): many items' sale prices saved at once, in rupees. */
export const MAX_RATE_CHANGES = 5000;
export const changeRatesSchema = z.object({
  changes: z
    .array(
      z.object({
        itemId: z.string().min(1),
        salePrice: z.number().nonnegative("A price can't be negative").max(100_000_000, "That price is too big"),
        /** The price the screen showed: a row whose price changed since is skipped, not overwritten. */
        expected: z.number().nonnegative().optional(),
      }),
    )
    .min(1, "Change at least one price")
    .max(MAX_RATE_CHANGES, `Change at most ${MAX_RATE_CHANGES} prices at once`),
  /** Putting back the prices of a change just made (only worded differently in the activity log). */
  undo: z.boolean().optional(),
});
export type ChangeRatesInput = z.input<typeof changeRatesSchema>;
