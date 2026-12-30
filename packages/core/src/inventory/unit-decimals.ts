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
