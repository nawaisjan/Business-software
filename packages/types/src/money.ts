/**
 * Money is always stored and passed as an integer number of paisa (1/100 of a rupee),
 * never as a float — avoids floating-point rounding errors in totals/discounts/tax.
 */
export type Paisa = number & { readonly __brand: "Paisa" };

export function toPaisa(rupees: number): Paisa {
  return Math.round(rupees * 100) as Paisa;
}

export function toRupees(paisa: Paisa | number): number {
  return paisa / 100;
}

/**
 * Always two decimals ("Rs 1,250.00", "Rs 12.50") so amounts line up and paisa are never hidden.
 * `whole`: no decimals, for labels that are always whole rupees (cash note buttons).
 */
export function formatMoney(paisa: Paisa | number, options?: { whole?: boolean }): string {
  const digits = options?.whole ? 0 : 2;
  return `Rs ${toRupees(paisa).toLocaleString("en-PK", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
