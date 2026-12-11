import { z } from "zod";
import { ACCOUNT_TYPES } from "@business-suite/types";

/** The Money book's Type filter, in shopkeeper words (plans/research/cash-bank.md). */
export const MONEY_BOOK_TYPES = ["sales", "purchases", "payments", "expenses", "owner", "loans", "moved", "other"] as const;
export type MoneyBookType = (typeof MONEY_BOOK_TYPES)[number];

export const listMoneyBookSchema = z.object({
  start: z.number().int(),
  /** Exclusive. */
  end: z.number().int(),
  accountId: z.string().min(1).optional(),
  /** Only these kinds of account: Cash & Bank's Cash tab asks for cash, its Bank tab for banks and wallets. */
  accountTypes: z.array(z.enum(ACCOUNT_TYPES)).min(1).optional(),
  type: z.enum(MONEY_BOOK_TYPES).optional(),
  /** What it was, a bill number or a party's name. */
  search: z.string().trim().max(100).optional(),
  /** Only one branch's money: its cash drawer, and its share of the shared banks (plans/research/branches.md, B4). */
  branchId: z.string().min(1).optional(),
  /** Rows already shown (the "Show more" button asks for the next page). */
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
});
export type ListMoneyBookInput = z.input<typeof listMoneyBookSchema>;
