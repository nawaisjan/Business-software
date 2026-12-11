import type { TFunction } from "i18next";
import type { PartyStatementRow } from "@business-suite/core";

/** Khata entry kinds (ledger_events.refType) → their parties:ledger.types key. */
const LEDGER_TYPE_KEYS: Record<string, string> = {
  sale: "sale",
  purchase: "purchase",
  payment: "payment",
  opening_balance: "openingBalance",
  sale_return: "saleReturn",
  purchase_return: "purchaseReturn",
  reversal: "reversal",
  cheque: "cheque",
  cheque_charge: "chequeCharge",
  settlement_discount: "settlementDiscount",
};

/** What a khata entry is, in shop words ("Sale", "Cheque 001234 bounced"): the khata, statements and reports. */
export function ledgerTypeLabel(
  t: TFunction,
  row: Pick<PartyStatementRow, "refType" | "chequeNumber" | "reversedRefType">,
): string {
  const key =
    row.refType === "reversal" && row.reversedRefType === "cheque"
      ? "chequeBounced"
      : (row.refType && LEDGER_TYPE_KEYS[row.refType]) || "adjustment";
  return t(`parties:ledger.types.${key}`, { number: row.chequeNumber ?? "" });
}
