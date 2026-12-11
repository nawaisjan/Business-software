import type { DbClient } from "@business-suite/db";
import type { StockAdjustmentReason } from "@business-suite/types";
import type { LedgerAccountTarget } from "./chart";
import { postJournal } from "./post-journal";

/** Where a stock adjustment's value goes: the owner's own use, the shop's use, or a loss/gain. */
function adjustmentAccount(reason: StockAdjustmentReason | null, valueDelta: number): LedgerAccountTarget {
  if (reason === "owner_use") return "drawings";
  if (reason === "shop_use") return { expenseCategory: "Used in the shop" };
  return valueDelta < 0 ? "stock_loss" : "stock_gain";
}

/** The books for one stock in/out row (its own document): stock against its reason's account. */
export function postStockAdjustment(
  db: DbClient,
  businessId: string,
  row: { id: string; valueDelta: number; adjustmentReason: StockAdjustmentReason | null },
  date: number,
  history?: boolean,
) {
  return postJournal(db, {
    businessId,
    date,
    refType: "adjustment",
    refId: row.id,
    fromLedgers: [{ rowIds: [row.id] }],
    balanceTo: adjustmentAccount(row.adjustmentReason, row.valueDelta),
    history,
  });
}
