import { sqliteTable, text, integer, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

/**
 * Human-readable document numbers (A-000123). One counter per business, per device, per
 * document type: each till numbers independently (Shopify-style register prefix), so two
 * tills selling offline can never produce the same number. `nextNumber` is the number the
 * next document will get; it only moves forward, and only inside the transaction that
 * creates the document (see core/numbering/next-document-number.ts).
 *
 * This is a counter, not a ledger: updating `nextNumber` in place is intended.
 */
export const numberSeries = sqliteTable(
  "number_series",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** "sale" today; purchases/returns/transfers will use their own series. */
    docType: text("doc_type").notNull(),
    /** Short code of the till/device that owns this series (e.g. "A"). */
    deviceCode: text("device_code").notNull(),
    nextNumber: integer("next_number").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => ({
    oneSeriesPerDevice: uniqueIndex("number_series_business_doc_device_idx").on(t.businessId, t.docType, t.deviceCode),
  }),
);

export type NumberSeries = typeof numberSeries.$inferSelect;
