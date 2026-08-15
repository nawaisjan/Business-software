import { z } from "zod";
import { ACCOUNT_TYPES } from "@business-suite/db/schema";

export const createAccountSchema = z.object({
  name: z.string().trim().min(1, "Account name is required"),
  type: z.enum(ACCOUNT_TYPES),
  openingBalance: z.number().finite().default(0),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

/** A single cash-in/cash-out or bank deposit/withdraw entry — deliberately just 3 fields. */
export const recordAccountTransactionSchema = z.object({
  accountId: z.string().min(1),
  direction: z.enum(["in", "out"]),
  amount: z.number().positive("Amount must be greater than 0"),
  reason: z.string().trim().optional(),
  date: z.number().int().positive(),
});

export type RecordAccountTransactionInput = z.infer<typeof recordAccountTransactionSchema>;
