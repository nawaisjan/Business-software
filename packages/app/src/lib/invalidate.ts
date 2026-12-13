import type { QueryClient } from "@tanstack/react-query";

/**
 * Every query a sale, purchase, payment, void or stock change can affect: stock and item
 * values (transfers included), khata balances, cash/bank, reports, alerts and the Home numbers. One list, so no screen
 * forgets one (only screens on display refetch; the rest are just marked stale).
 */
const BUSINESS_DATA_KEYS = [
  ["items"],
  ["parties"],
  ["accounts"],
  ["reports"],
  ["purchases"],
  // A khata payment can settle a bill (ledger/bill-matching): its drawer and history change too.
  ["sales", "detail"],
  ["sales", "history"],
  ["dashboard-summary"],
  ["shifts"],
  ["alerts"],
  // Reports → FBR bills (a new tax bill waits for FBR; a deleted one leaves the list).
  ["fbr-bills"],
] as const;

export function invalidateBusinessData(queryClient: QueryClient) {
  for (const queryKey of BUSINESS_DATA_KEYS) void queryClient.invalidateQueries({ queryKey });
  // Every report from the books ("books-…" keys): any of these writes changes them.
  void queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("books-"),
  });
}
