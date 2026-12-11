/** Pakistani notes a customer is likely to hand over for a bill. */
const NOTES = [50, 100, 500, 1000, 5000];

/**
 * Cash amounts (rupees) to offer as one-tap buttons for a bill (plans/research/pos-ui.md):
 * the next round amount for each note size above the bill, lowest first, at most `max`.
 * The exact amount is offered separately.
 */
export function quickCashAmounts(totalRupees: number, max = 4): number[] {
  if (!(totalRupees > 0)) return [];
  const amounts = new Set<number>();
  for (const note of NOTES) {
    const next = Math.ceil(totalRupees / note) * note;
    amounts.add(next > totalRupees ? next : next + note);
  }
  return [...amounts].sort((a, b) => a - b).slice(0, max);
}
