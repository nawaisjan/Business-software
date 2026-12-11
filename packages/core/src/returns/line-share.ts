/**
 * The part of a sale line's amount (refund or cost) that belongs to `qty` of its units,
 * given what earlier returns already took. The units that finish the line get exactly
 * what's left, so returns can never add up to more than the line's amount (no rounding drift).
 */
export function lineShare(input: {
  /** Amount for the whole line (paisa). */
  lineAmount: number;
  lineQty: number;
  /** Units and amount earlier returns already took from this line. */
  returnedQty: number;
  returnedAmount: number;
  qty: number;
}): number {
  if (input.returnedQty + input.qty >= input.lineQty) return input.lineAmount - input.returnedAmount;
  return Math.round((input.qty * input.lineAmount) / input.lineQty);
}

/**
 * Each line's share of the bill after the invoice discount and tax (what the customer
 * actually paid for it), in whole paisa that add up to exactly `saleTotal`
 * (largest-remainder rounding — per-line rounding could be a few paisa off in total).
 */
export function billShares(lineTotals: number[], saleSubtotal: number, saleTotal: number): number[] {
  if (saleSubtotal <= 0) return lineTotals.map(() => 0);
  const exact = lineTotals.map((t) => (t * saleTotal) / saleSubtotal);
  const shares = exact.map(Math.floor);
  let left = saleTotal - shares.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0 && k < byRemainder.length; k++, left--) shares[byRemainder[k]!.i]! += 1;
  return shares;
}
