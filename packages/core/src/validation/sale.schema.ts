import { z } from "zod";
import { PAYMENT_MODES, SALE_CHANNELS } from "@business-suite/types";
import { discountFields } from "./discount";
import { lineQuantity } from "./quantity";
import { lineDescriptionSchema } from "./line-description";

const saleLineItemSchema = z
  .object({
    /** The item sold; left out on a custom line (sold as the shop's "Other item"). */
    itemId: z.string().min(1).optional(),
    /** A custom line's name ("Plastic bag"): a price for something not in the item list. */
    name: z.string().trim().min(1, "Give the custom item a name").max(60, "Keep the name under 60 characters").optional(),
    qty: lineQuantity,
    unitPrice: z.number().nonnegative(),
    /** The pack it was entered in (qty is still in base units); none = the base unit. */
    packingId: z.string().min(1).optional(),
    description: lineDescriptionSchema,
    /** On this line alone, before the bill discount. */
    ...discountFields,
  })
  .refine((line) => !!line.itemId !== !!line.name, "Each line needs an item, or a name for a custom item");

/** items.min(1) is the server-side twin of the "can't save a sale with zero items" rule (§4.4). */
export const createSaleSchema = z.object({
  partyId: z.string().min(1).nullable(),
  branchId: z.string().min(1).optional(),
  date: z.number().int().positive(),
  items: z.array(saleLineItemSchema).min(1, "Add at least one item before saving"),
  ...discountFields,
  /** Extra charges on top of the goods (rupees), e.g. delivery; not taxed. */
  charges: z.number().nonnegative().optional(),
  chargesLabel: z.string().trim().max(40, "Keep the charge name under 40 characters").optional(),
  /** Start of the day an unpaid khata bill is due; none = the customer's credit days. */
  dueDate: z.number().int().positive().nullish(),
  paymentMode: z.enum(PAYMENT_MODES).optional(),
  notes: z.string().trim().optional(),
  channel: z.enum(SALE_CHANNELS),
  /** Tenders (rupees) — cash, bank, wallet accounts. Change is only ever given from cash. */
  payments: z
    .array(z.object({ accountId: z.string().min(1), amount: z.number().positive("Payment must be more than 0") }))
    .max(10)
    .optional(),
  /** Stock leaves this warehouse (default: the till's). */
  warehouseId: z.string().min(1).optional(),
  /** A return refunded as exchange credit, applied in full to this sale. */
  exchangeReturnId: z.string().min(1).optional(),
  /** "Bring back": the deleted bill this sale makes again (plans/research/bills.md "Deleted bills"). */
  remadeFromSaleId: z.string().min(1).optional(),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;

export const recordSalePaymentSchema = z.object({
  saleId: z.string().min(1),
  amount: z.number().positive("Amount must be greater than 0"),
  accountId: z.string().min(1),
  date: z.number().int().positive(),
});

export type RecordSalePaymentInput = z.infer<typeof recordSalePaymentSchema>;
