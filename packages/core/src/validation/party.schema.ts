import { z } from "zod";
import { PARTY_TYPES, PAYMENT_DIRECTIONS, PROVINCES } from "@business-suite/types";
import { strnSchema, taxIdSchema } from "./tax-id";

/**
 * Form-facing contract (rupees, human units) — shared verbatim between the Add Party
 * form (React Hook Form) and the IPC/API handler that persists it, so the two can never
 * silently drift apart. Money is converted to paisa at the persistence boundary, not here.
 */
const partyDetailsSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(200).optional(),
  /** NTN or CNIC, printed on tax invoices and in the sales tax registers. */
  taxId: taxIdSchema,
  /** Sales tax registration: with one, no further tax is added to their bills. */
  strn: strnSchema,
  /** FBR province; blank = not given. */
  province: z.enum(PROVINCES).nullable().optional(),
  /** Add advance income tax (236H) to their bills (omitted = off for a new party, unchanged on edit). */
  advanceTax: z.boolean().optional(),
  /** Rupees; blank = no limit. */
  creditLimit: z.number().positive("Credit limit must be more than 0").optional(),
  /** Payment terms; blank = the shop's default. */
  creditDays: z.number().int("Whole days only").min(0).max(365).optional(),
  /** Area or route for collection rounds; blank = no area. */
  area: z.string().trim().max(60).optional(),
  /** The party asked not to get payment reminders (omitted = off for a new party, unchanged on edit). */
  remindersOff: z.boolean().optional(),
});

export const createPartySchema = partyDetailsSchema.extend({
  type: z.enum(PARTY_TYPES),
  openingBalance: z.number().finite().default(0),
});

export type CreatePartyInput = z.infer<typeof createPartySchema>;

/**
 * Editing replaces every detail (blank clears it); type and reminders-off stay when omitted. The type can change (a supplier who starts
 * buying becomes "both"): it only labels the party, the balance never depends on it. The
 * opening balance stays as created (it's a ledger entry).
 */
export const updatePartySchema = partyDetailsSchema.extend({ partyId: z.string().min(1), type: z.enum(PARTY_TYPES).optional() });

export type UpdatePartyInput = z.infer<typeof updatePartySchema>;

export const partyIdsSchema = z.array(z.string().min(1)).min(1, "Select at least one customer or supplier").max(10_000);

/** Customers/Suppliers → select → Set area / Reminders on or off: what's given changes for all of them. */
export const setPartiesDetailsSchema = z
  .object({
    partyIds: partyIdsSchema,
    /** Blank or null = no area. */
    area: z.string().trim().max(60).nullable().optional(),
    remindersOff: z.boolean().optional(),
  })
  .refine((v) => v.area !== undefined || v.remindersOff !== undefined, "Nothing to change");

export type SetPartiesDetailsInput = z.infer<typeof setPartiesDetailsSchema>;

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
  /**
   * Rupees knocked off on settlement ("pay Rs 9,800 and we'll call it Rs 10,000"); for a
   * supplier, the discount they gave us. Posted as its own khata entry, never to cash/bank.
   */
  discount: z.number().min(0, "The discount can't be negative").optional(),
  notes: z.string().trim().optional(),
  date: z.number().int().positive(),
  /**
   * Which bills this money is for (plans/research/bill-payments.md): sales for money received,
   * purchases for money paid. Rupees. Money not linked settles the oldest bills first.
   */
  links: z
    .array(z.object({ billId: z.string().min(1), amount: z.number().positive("Amount must be greater than 0") }))
    .max(500)
    .optional(),
});

/** "Bring back": a new payment made again from a deleted one (plans/research/bills.md "Deleted bills"). */
export const newPartyPaymentSchema = recordPartyPaymentSchema.extend({
  remadeFromId: z.string().min(1).optional(),
});

export type RecordPartyPaymentInput = z.infer<typeof newPartyPaymentSchema>;

/** Editing a payment reverses the original entry and posts this as a fresh corrected one. */
export const editPartyPaymentSchema = recordPartyPaymentSchema.extend({
  entryId: z.string().min(1),
});

export type EditPartyPaymentInput = z.infer<typeof editPartyPaymentSchema>;

/** A cheque received from ("in") or given to ("out") a party; it waits as pending until it clears. */
export const recordChequeSchema = z.object({
  partyId: z.string().min(1),
  direction: z.enum(PAYMENT_DIRECTIONS),
  number: z.string().trim().min(1, "Cheque number is required").max(30),
  bank: z.string().trim().min(1, "Bank is required").max(60),
  amount: z.number().positive("Amount must be greater than 0"),
  /** Start of the day written on the cheque (past = normal cheque, future = post-dated). */
  chequeDate: z.number().int().positive(),
  note: z.string().trim().max(200).optional(),
});

export type RecordChequeInput = z.infer<typeof recordChequeSchema>;

export const clearChequeSchema = z.object({
  chequeId: z.string().min(1),
  accountId: z.string().min(1, "Choose the account"),
  date: z.number().int().positive(),
});

export type ClearChequeInput = z.infer<typeof clearChequeSchema>;

export const bounceChequeSchema = z.object({
  chequeId: z.string().min(1),
  reason: z.string().trim().max(120).optional(),
  /** Rupees the bank charged us, added to the customer's khata (cheques received only). */
  charge: z.number().min(0).optional(),
  date: z.number().int().positive(),
});

export type BounceChequeInput = z.infer<typeof bounceChequeSchema>;

const chequeIdsSchema = z.array(z.string().min(1)).min(1, "Select at least one cheque").max(1000);

/** Cheques → select → Mark cleared: one account and day for all of them (one deposit slip). */
export const clearChequesSchema = clearChequeSchema.omit({ chequeId: true }).extend({ chequeIds: chequeIdsSchema });
export type ClearChequesInput = z.infer<typeof clearChequesSchema>;

/** Cheques → select → Mark bounced. A bank charge is added one cheque at a time (it differs per cheque). */
export const bounceChequesSchema = bounceChequeSchema
  .omit({ chequeId: true, charge: true })
  .extend({ chequeIds: chequeIdsSchema });
export type BounceChequesInput = z.infer<typeof bounceChequesSchema>;
