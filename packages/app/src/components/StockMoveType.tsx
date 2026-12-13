import { useTranslation } from "react-i18next";
import type { ItemLedgerRow } from "@business-suite/core";

const LEDGER_REASON_KEYS: Record<string, string> = {
  opening_stock: "openingStock",
  sale: "sale",
  purchase: "purchase",
  sale_return: "saleReturn",
  purchase_return: "purchaseReturn",
  manual_adjustment: "manualAdjustment",
  transfer_in: "transferIn",
  transfer_out: "transferOut",
  sale_void: "saleVoid",
  purchase_void: "purchaseVoid",
  sale_return_void: "saleReturnVoid",
  purchase_return_void: "purchaseReturnVoid",
  adjustment_void: "adjustmentVoid",
};

type MoveRow = Pick<ItemLedgerRow, "reason" | "refType" | "changeQty" | "adjustmentReason" | "note">;

/** "Stock out · Damaged", "Undone · Expired", "Sale"… (screen and export). */
export function useStockMoveLabel() {
  const { t } = useTranslation("items");
  return (row: MoveRow) => {
    const base =
      row.refType === "reversal" && row.reason === "manual_adjustment"
        ? t("ledger.reasons.undone")
        : row.reason === "manual_adjustment"
          ? t(row.changeQty >= 0 ? "stockIn" : "stockOut")
          : t(`ledger.reasons.${LEDGER_REASON_KEYS[row.reason] ?? "manualAdjustment"}`);
    return row.adjustmentReason ? `${base} · ${t(`adjust.reasons.${row.adjustmentReason}`)}` : base;
  };
}

/** The type label with the note underneath (item history and the Stock tab). */
export function StockMoveType({ row }: { row: MoveRow }) {
  const label = useStockMoveLabel();
  return (
    <div className="flex flex-col">
      <span>{label(row)}</span>
      {row.note && <span className="text-caption text-neutral-500">{row.note}</span>}
    </div>
  );
}

/** A stock change in green (+) or red (−). */
export function StockQty({ qty }: { qty: number }) {
  return (
    <span className={qty >= 0 ? "text-success-600" : "text-danger-600"}>
      {qty >= 0 ? "+" : ""}
      {qty}
    </span>
  );
}
