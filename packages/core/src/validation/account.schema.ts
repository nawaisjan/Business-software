import { z } from "zod";
import { ACCOUNT_TYPES } from "@business-suite/types";

const accountName = z
  .string()
  .trim()
  .min(1, "Account name is required")
  .max(60)
  .transform((v) => v.replace(/\s+/g, " "));
/** IBAN, account or wallet number: optional, shown on the account. Null is accepted: a form sends its parsed value. */
const accountNumber = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((v) => v || null);

export const createAccountSchema = z.object({
  name: accountName,
  type: z.enum(ACCOUNT_TYPES),
  accountNumber,
  openingBalance: z.number().finite().default(0),
});

export type CreateAccountInput = z.input<typeof createAccountSchema>;

/** Rename an account, change its number, or switch it between Bank and Wallet. History keeps pointing at it by id. */
export const updateAccountSchema = z.object({
  id: z.string().min(1),
  name: accountName,
  type: z.enum(ACCOUNT_TYPES),
  accountNumber,
});

export type UpdateAccountInput = z.input<typeof updateAccountSchema>;

export const closeAccountSchema = z.object({ id: z.string().min(1), closed: z.boolean() });

export type CloseAccountInput = z.infer<typeof closeAccountSchema>;

/** Move money between two of the shop's own accounts (cash ⇄ bank, bank ⇄ bank): not income or expense. */
export const transferMoneySchema = z
  .object({
    fromAccountId: z.string().min(1, "Choose where the money comes from"),
    toAccountId: z.string().min(1, "Choose where the money goes"),
    amount: z.number().positive("Amount must be greater than 0"),
    note: z.string().trim().max(200).optional(),
    date: z.number().int().positive(),
  })
  .refine((input) => input.fromAccountId !== input.toAccountId, {
    message: "Choose two different accounts",
    path: ["toAccountId"],
  });

export type TransferMoneyInput = z.infer<typeof transferMoneySchema>;
