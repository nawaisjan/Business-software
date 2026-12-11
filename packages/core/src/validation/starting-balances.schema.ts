import { z } from "zod";

const amount = z.number().finite();

/** The Starting balances page (plans/research/accounting.md, step 4c). Amounts in rupees. */
export const saveStartingBalancesSchema = z.object({
  /** The day the balances are "as of". */
  asOf: z.number().int().positive(),
  /** Money in each cash/bank account on that day. */
  accounts: z.array(z.object({ accountId: z.string().min(1), amount })),
  /** Khata on that day: + they owe you, − you owe them. */
  parties: z.array(z.object({ partyId: z.string().min(1), amount })),
  /** Loans still owed on that day; a new lender has `lender` instead of `loanId`. */
  loans: z.array(
    z
      .object({
        loanId: z.string().min(1).optional(),
        lender: z.string().trim().max(60, "Keep the name under 60 characters").optional(),
        amount: amount.min(0, "A loan can't be below zero"),
      })
      .refine((l) => l.loanId || l.lender, { message: "Who lent the money?", path: ["lender"] }),
  ),
});

export type SaveStartingBalancesInput = z.infer<typeof saveStartingBalancesSchema>;
