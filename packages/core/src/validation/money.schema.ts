import { z } from "zod";
import { MONEY_ENTRY_KINDS } from "@business-suite/types";

export const recordMoneySchema = z
  .object({
    accountId: z.string().min(1, "Choose the account"),
    kind: z.enum(MONEY_ENTRY_KINDS),
    /** Rupees moved (for a loan repayment: the loan part plus interest). */
    amount: z.number().positive("Amount must be more than 0"),
    /** "loan_repaid": rupees of the amount that were interest. */
    interest: z.number().min(0, "Interest can't be negative").optional(),
    /** A loan already recorded; for a new loan give `lender` instead. */
    loanId: z.string().min(1).optional(),
    lender: z.string().trim().max(60, "Keep the name under 60 characters").optional(),
    /** "other_income": what it was for. */
    category: z.string().trim().max(60).optional(),
    note: z.string().trim().max(200).optional(),
    date: z.number().int().positive(),
    /** "Bring back": the deleted entry this one is made again from. */
    remadeFromId: z.string().min(1).optional(),
  })
  .superRefine((input, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (input.kind === "loan_taken" && !input.loanId && !input.lender) issue("lender", "Who lent the money?");
    if (input.kind === "loan_repaid" && !input.loanId) issue("loanId", "Choose the loan");
    if (input.kind === "other_income" && !input.category) issue("category", "Choose or type what it was for");
    if (input.interest && input.kind !== "loan_repaid") issue("interest", "Only a loan repayment has interest");
    if ((input.interest ?? 0) > input.amount) issue("interest", "Interest can't be more than the amount paid");
  });

export type RecordMoneyInput = z.infer<typeof recordMoneySchema>;
