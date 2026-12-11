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
  ["dashboard-summary"],
  ["shifts"],
  ["alerts"],
] as const;

export function invalidateBusinessData(queryClient: QueryClient) {
  for (const queryKey of BUSINESS_DATA_KEYS) void queryClient.invalidateQueries({ queryKey });
}
