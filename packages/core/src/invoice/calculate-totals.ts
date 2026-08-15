import type { Paisa } from "@business-suite/types";

export interface InvoiceLineItem {
  qty: number;
  unitPrice: Paisa | number;
}

export interface InvoiceDiscount {
  /** 0-100. Ignored if flatAmount is provided. */
  percent?: number;
  flatAmount?: Paisa | number;
}

export interface InvoiceTax {
  /** 0-100, applied after discount. */
  percent?: number;
}

export interface InvoiceTotals {
  subtotal: Paisa;
  discountAmount: Paisa;
  taxAmount: Paisa;
  total: Paisa;
}

/**
 * Pure function — no DB, no framework. Used identically by the New Sale form (live preview)
 * and the API/IPC layer that persists the sale, so client and server can never disagree
 * on what a total should be.
 */
export function calculateInvoiceTotals(
  lineItems: InvoiceLineItem[],
  discount?: InvoiceDiscount,
  tax?: InvoiceTax,
): InvoiceTotals {
  const subtotal = lineItems.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);

  let discountAmount = 0;
  if (discount?.flatAmount != null) {
    discountAmount = discount.flatAmount;
  } else if (discount?.percent) {
    discountAmount = Math.round((subtotal * discount.percent) / 100);
  }
  discountAmount = Math.min(discountAmount, subtotal);

  const taxableAmount = subtotal - discountAmount;
  const taxAmount = tax?.percent ? Math.round((taxableAmount * tax.percent) / 100) : 0;

  const total = taxableAmount + taxAmount;

  return {
    subtotal: subtotal as Paisa,
    discountAmount: discountAmount as Paisa,
    taxAmount: taxAmount as Paisa,
    total: total as Paisa,
  };
}
