// GENERATED from src/schema/payment-links.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";
import { ledgerEvents } from "./ledger-events";
import { sales } from "./sales";
import { purchases } from "./purchases";

/**
 * APPEND-ONLY. "This much of khata payment X is for bill Y" (plans/research/bill-payments.md).
 * No money moves: the payment is already on the khata and in cash/bank. Links only decide which
 * bills that money settles; money not linked settles the oldest bills (core ledger/bill-matching).
 * A link is never changed: editing a payment reverses its entry (which frees its links) and
 * posts a new entry with new links. Amounts are capped when read, so conflicting offline links
 * can never settle more than a bill or a payment holds.
 */
export const paymentLinks = mysqlTable(
  "payment_links",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    partyId: foreignId("party_id")
      .notNull()
      .references(() => parties.id),
    /** The khata payment (ledger_events row) the money came from or went out as. */
    entryId: foreignId("entry_id")
      .notNull()
      .references(() => ledgerEvents.id),
    /** Exactly one of saleId (money received) or purchaseId (money paid). */
    saleId: foreignId("sale_id").references(() => sales.id),
    purchaseId: foreignId("purchase_id").references(() => purchases.id),
    /** Paisa, > 0. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => ({
    partyIdx: index("payment_links_party_idx").on(t.partyId),
  }),
);

export type PaymentLink = typeof paymentLinks.$inferSelect;
export type NewPaymentLink = typeof paymentLinks.$inferInsert;
