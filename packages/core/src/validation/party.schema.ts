import { z } from "zod";
import { PARTY_TYPES, PAYMENT_DIRECTIONS } from "@business-suite/types";

/**
 * Form-facing contract (rupees, human units) — shared verbatim between the Add Party
 * form (React Hook Form) and the IPC/API handler that persists it, so the two can never
 * silently drift apart. Money is converted to paisa at the persistence boundary, not here.
 */
export const createPartySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().optional(),
  type: z.enum(PARTY_TYPES),
  address: z.string().trim().optional(),
  openingBalance: z.number().finite().default(0),
  creditLimit: z.number().positive().optional(),
});

export type CreatePartyInput = z.infer<typeof createPartySchema>;

/**
 * A standalone payment against a party's khata balance — not tied to any specific
 * sale/purchase invoice (e.g. the customer settling part of what they owe, or the
 * shop handing them cash). See record-party-payment.ts for the sign convention.
 */
export const recordPartyPaymentSchema = z.object({
  partyId: z.string().min(1),
  accountId: z.string().min(1),
  direction: z.enum(PAYMENT_DIRECTIONS),
  amount: z.number().positive("Amount must be greater than 0"),
  notes: z.string().trim().optional(),
  date: z.number().int().positive(),
});

export type RecordPartyPaymentInput = z.infer<typeof recordPartyPaymentSchema>;

/** Editing a payment reverses the original entry and posts this as a fresh corrected one. */
export const editPartyPaymentSchema = recordPartyPaymentSchema.extend({
  entryId: z.string().min(1),
});

export type EditPartyPaymentInput = z.infer<typeof editPartyPaymentSchema>;
