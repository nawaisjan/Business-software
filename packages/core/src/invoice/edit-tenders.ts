import type { SaleDetail } from "./get-sale-detail";

/** One way a bill is paid, as the payment box holds it (rupees); no amount = the rest of the bill. */
export interface EditTender {
  accountId: string;
  amount?: number;
}

/**
 * How a saved sale was paid, for its edit: the payment box starts with the money that really came in.
 * - A customer's bill keeps each amount, so what they still owe stays on their khata (nothing paid = 0).
 * - A walk-in always pays in full, so one amount (cash first) is left to follow the corrected total.
 * Money in an account that takes no payments now (closed) is shown as cash.
 */
export function editTenders(
  sale: Pick<SaleDetail, "partyId" | "payments">,
  accounts: { id: string; type: string }[],
): EditTender[] {
  const cashId = accounts.find((a) => a.type === "cash")?.id;
  const paid = new Map<string, number>();
  for (const p of sale.payments) {
    // A minus is return credit paid out in cash: worked out again from the new total.
    if (p.amount <= 0) continue;
    const id = accounts.some((a) => a.id === p.accountId) ? p.accountId : cashId;
    if (id) paid.set(id, (paid.get(id) ?? 0) + p.amount);
  }
  const tenders: EditTender[] = [...paid].map(([accountId, paisa]) => ({ accountId, amount: paisa / 100 }));
  if (sale.partyId) return tenders.length || !cashId ? tenders : [{ accountId: cashId, amount: 0 }];
  const rest = tenders.find((t) => t.accountId === cashId) ?? tenders.at(-1);
  return tenders.map((t) => (t === rest ? { accountId: t.accountId } : t));
}
