/**
 * How many decimals a quantity may have (plans/research/selling-in-parts.md). Pure: screens use it too.
 * A unit says it (units.decimals: 0 = whole numbers only, up to 3 = 1.250 Kg); an item without a unit
 * sells in whole numbers, like a piece.
 */
export const MAX_QTY_DECIMALS = 3;

/** Units that are weighed or measured, and the decimals they start with (the same list as migration 0077). */
const MEASURED: Record<string, number> = Object.fromEntries([
  ...["kg", "kgs", "kilo", "kilogram", "kilograms", "litre", "liter", "litres", "liters", "ltr"].map((n) => [n, 3]),
  ...["ton", "tons", "tonne", "maund", "mann", "gallon"].map((n) => [n, 3]),
  ...["meter", "metre", "meters", "metres", "mtr", "feet", "foot", "ft", "gaz", "yard", "yards"].map((n) => [n, 2]),
]);

/** The decimals a new unit starts with, guessed from its name ("Kg" → 3, "Piece" → 0). */
export function suggestUnitDecimals(name: string): number {
  return MEASURED[name.trim().toLowerCase()] ?? 0;
}

/** True when `qty` has no more than `decimals` decimals (on-screen maths leftovers don't count). */
export function fitsDecimals(qty: number, decimals: number): boolean {
  const scale = 10 ** decimals;
  return Math.abs(qty * scale - Math.round(qty * scale)) < 1e-6;
}

/** A quantity worked out in code, cleaned to 3 decimals (0.1 + 0.2 → 0.3, never 0.30000000000000004). */
export function roundQty(n: number): number {
  return Math.round(n * 10 ** MAX_QTY_DECIMALS) / 10 ** MAX_QTY_DECIMALS;
}

/**
 * Sell by amount ("Rs 100 ki cheeni", plans/research/selling-in-parts.md 2d): how much to weigh for `amount`
 * paisa of an item priced `price` paisa per unit. The quantity is cut down to the unit's decimals (never more
 * than the money pays for), and the price per unit is nudged up by a few paisa so the line comes to the amount.
 * Over 1 unit a paisa price can step past the amount, so it tries a few grams less until it lands exactly
 * (else the closest). Never below the item's price, so a cashier may do it.
 * null: nothing to weigh (no amount, a free item, or too little for the unit's smallest step).
 */
export function qtyForAmount(amount: number, price: number, decimals: number): { qty: number; unitPrice: number } | null {
  if (!(amount > 0) || !(price > 0)) return null;
  const scale = 10 ** decimals;
  const most = Math.floor((amount * scale) / price + 1e-9);
  let closest: { qty: number; unitPrice: number; off: number } | null = null;
  for (let steps = most; steps > 0 && steps > most - 20; steps--) {
    const qty = steps / scale;
    for (let p = Math.max(price, Math.floor(amount / qty) - 1); p <= Math.ceil(amount / qty) + 1; p++) {
      const off = Math.abs(Math.round(qty * p) - amount);
      if (off === 0) return { qty, unitPrice: p };
      if (!closest || off < closest.off) closest = { qty, unitPrice: p, off };
    }
  }
  return closest && { qty: closest.qty, unitPrice: closest.unitPrice };
}
