/**
 * How far a customer would go past their credit limit if `addedToKhata` more went on
 * their khata (paisa; 0 = within the limit or no limit). Only warns: see
 * plans/research/credit-control.md.
 */
export function creditLimitExcess(balance: number, addedToKhata: number, creditLimit: number | null | undefined): number {
  if (creditLimit == null || addedToKhata <= 0) return 0;
  return Math.max(0, balance + addedToKhata - creditLimit);
}
