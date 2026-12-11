import { z } from "zod";
import { LEDGER_ACCOUNT_TYPES, toPaisa } from "@business-suite/types";

/** Settings → Books: the accountant tools switch and the month lock (plans/research/accounting.md, step 7). */
export const updateBooksSettingsSchema = z.object({
  accountantTools: z.boolean(),
  /** The last moment of the last closed day (Unix ms); null: no month is closed. */
  closedThrough: z.number().int().positive().nullable(),
  /** Why a closed month is being reopened (needed only then). */
  reason: z.string().trim().max(200, "Keep the reason under 200 characters").optional(),
});
export type UpdateBooksSettingsInput = z.infer<typeof updateBooksSettingsSchema>;

/** An account the owner adds or renames (system accounts keep their type). */
export const saveLedgerAccountSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Enter a name").max(60, "Keep the name under 60 characters"),
  type: z.enum(LEDGER_ACCOUNT_TYPES),
});
export type SaveLedgerAccountInput = z.infer<typeof saveLedgerAccountSchema>;

const rupees = z.number().min(0, "Amounts can't be negative").max(1_000_000_000, "That amount is too large");

/** A manual entry: rupees per line, a debit or a credit; the debits must equal the credits. */
export const manualJournalSchema = z
  .object({
    date: z.number().int().positive(),
    note: z.string().trim().min(1, "Say what this entry is for").max(200, "Keep the note under 200 characters"),
    lines: z
      .array(z.object({ ledgerAccountId: z.string().min(1, "Choose the account"), debit: rupees, credit: rupees }))
      .min(2, "An entry needs at least two lines")
      .max(50, "An entry can have at most 50 lines"),
  })
  .superRefine((input, ctx) => {
    let debits = 0;
    let credits = 0;
    for (const [i, line] of input.lines.entries()) {
      const debit = toPaisa(line.debit);
      const credit = toPaisa(line.credit);
      if ((debit > 0) === (credit > 0))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", i, "debit"], message: "Enter a debit or a credit on each line" });
      debits += debit;
      credits += credit;
    }
    if (debits !== credits)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines"], message: "The debits and the credits must add up to the same amount" });
  });
export type ManualJournalInput = z.infer<typeof manualJournalSchema>;

export const voidManualJournalSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(3, "Say why it is being undone").max(200, "Keep the reason under 200 characters"),
});
export type VoidManualJournalInput = z.infer<typeof voidManualJournalSchema>;
