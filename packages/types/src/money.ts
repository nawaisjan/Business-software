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

export function formatMoney(paisa: Paisa | number, currencySymbol = "Rs"): string {
  const rupees = toRupees(paisa);
  return `${currencySymbol} ${rupees.toLocaleString("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
