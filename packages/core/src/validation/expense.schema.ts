import { z } from "zod";

export const createExpenseSchema = z.object({
  /** Rupees. */
  amount: z.number().positive("Amount must be more than 0"),
  category: z.string().trim().min(1, "Choose or type a category").max(60),
  accountId: z.string().min(1, "Choose the account it was paid from"),
  partyId: z.string().min(1).nullable().optional(),
  note: z.string().trim().max(200).optional(),
  date: z.number().int().positive(),
  /** "Bring back": the deleted expense this one is made again from. */
  remadeFromId: z.string().min(1).optional(),
});

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
