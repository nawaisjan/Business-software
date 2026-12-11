import type { SaleSearchResult } from "@business-suite/core";

/**
 * The sale with exactly this bill number: what a scanned bill barcode holds (plans/research/camera-scanning.md,
 * step 3). Null when there's none. Needs the "sales.return" permission, like the Returns search it uses.
 */
export async function findSaleByNumber(code: string): Promise<SaleSearchResult | null> {
  const number = code.trim().toUpperCase();
  if (!number) return null;
  const sales = await window.api.findSalesForReturn(number);
  return sales.find((sale) => sale.invoiceNumber.toUpperCase() === number) ?? null;
}
