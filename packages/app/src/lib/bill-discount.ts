import { toPaisa } from "@business-suite/types";
import type { InvoiceDiscount } from "@business-suite/core/client";

/** A discount on a bill or one of its lines, as typed: a percent or a flat rupee amount. */
export interface BillDiscountValue {
  kind: "percent" | "flat";
  value: number | undefined;
}

export const NO_DISCOUNT: BillDiscountValue = { kind: "percent", value: undefined };

/** For calculateInvoiceTotals (paisa). */
export function discountForTotals(d: BillDiscountValue): InvoiceDiscount | undefined {
  if (!d.value) return undefined;
  return d.kind === "flat" ? { flatAmount: toPaisa(d.value) } : { percent: d.value };
}

/** For the save call (rupees): discountPercent or discountFlat. */
export function discountForSave(d: BillDiscountValue): { discountPercent?: number; discountFlat?: number } {
  if (!d.value) return {};
  return d.kind === "flat" ? { discountFlat: d.value } : { discountPercent: d.value };
}
