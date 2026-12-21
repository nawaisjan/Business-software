import { and, eq } from "drizzle-orm";
import { numberSeries, currentDeviceCode } from "@business-suite/db";
import type { Db } from "../lib/db";

export type NumberedDocType = "sale" | "sale_return" | "purchase_return" | "manual_journal" | "stock_transfer";

/** Printed before the number so documents can't be confused: A-000123 is a sale, SR-A-000004 a sale return. */
const DOC_PREFIX: Record<NumberedDocType, string> = {
  sale: "",
  sale_return: "SR-",
  purchase_return: "PR-",
  manual_journal: "JV-",
  stock_transfer: "TR-",
};

const SEQUENCE_DIGITS = 6;

export function formatDocumentNumber(deviceCode: string, sequence: number, docType: NumberedDocType = "sale"): string {
  return `${DOC_PREFIX[docType]}${deviceCode}-${String(sequence).padStart(SEQUENCE_DIGITS, "0")}`;
}

/** Documents whose numbers must stay different: table → its number column and series. */
export const NUMBERED_TABLES: Record<string, { column: string; docType: NumberedDocType }> = {
  sales: { column: "invoice_number", docType: "sale" },
  sale_returns: { column: "return_number", docType: "sale_return" },
  purchase_returns: { column: "return_number", docType: "purchase_return" },
  manual_journals: { column: "number", docType: "manual_journal" },
  stock_transfers: { column: "number", docType: "stock_transfer" },
};

/** The device and place in its series behind a printed number; null when it isn't one of ours. */
export function parseDocumentNumber(number: string, docType: NumberedDocType): { deviceCode: string; sequence: number } | null {
  const prefix = DOC_PREFIX[docType];
  const match = number.startsWith(prefix) ? /^([^-]+)-(\d+)(?:-\d+)?$/.exec(number.slice(prefix.length)) : null;
  return match ? { deviceCode: match[1]!, sequence: Number(match[2]) } : null;
}

/**
 * A document with this number arrived from elsewhere: its device's series here goes on after it.
 * After a restore from an older backup the series is behind, and would give the same numbers again.
 */
export async function skipUsedNumber(
  tx: Db,
  input: NextDocumentNumberInput & { deviceCode: string; sequence: number },
): Promise<void> {
  const { businessId, docType, deviceCode } = input;
  const nextNumber = input.sequence + 1;
  const where = and(
    eq(numberSeries.businessId, businessId),
    eq(numberSeries.docType, docType),
    eq(numberSeries.deviceCode, deviceCode),
  );
  const [series] = await tx.select().from(numberSeries).where(where);
  if (!series) await tx.insert(numberSeries).values({ businessId, docType, deviceCode, nextNumber });
  else if (series.nextNumber < nextNumber)
    await tx.update(numberSeries).set({ nextNumber }).where(eq(numberSeries.id, series.id));
}

export interface NextDocumentNumberInput {
  businessId: string;
  docType: NumberedDocType;
}

/**
 * Takes the next number (A-000001, A-000002, …) from the business/device/doc-type series, for
 * the device the write comes from (the writer context): each till numbers on its own, so
 * offline tills never produce the same number.
 * Must run inside the transaction that saves the document: if that transaction rolls
 * back, the number is released too, so failures never leave gaps or reuse numbers.
 * (On the MariaDB server this becomes SELECT … FOR UPDATE; SQLite transactions are
 * already serialized.)
 */
export async function nextDocumentNumber(tx: Db, input: NextDocumentNumberInput): Promise<string> {
  const deviceCode = currentDeviceCode();
  const where = and(
    eq(numberSeries.businessId, input.businessId),
    eq(numberSeries.docType, input.docType),
    eq(numberSeries.deviceCode, deviceCode),
  );

  const series = (await tx.select().from(numberSeries).where(where))[0];
  const sequence = series?.nextNumber ?? 1;

  if (series) {
    await tx
      .update(numberSeries)
      .set({ nextNumber: sequence + 1 })
      .where(eq(numberSeries.id, series.id));
  } else {
    await tx
      .insert(numberSeries)
      .values({ businessId: input.businessId, docType: input.docType, deviceCode, nextNumber: sequence + 1 });
  }

  return formatDocumentNumber(deviceCode, sequence, input.docType);
}

/**
 * The number the next document of this type will get on this device, without taking it (the New
 * Sale screen shows it). Only a preview: another sale saved first on the same device takes it.
 */
export async function peekDocumentNumber(db: Db, input: NextDocumentNumberInput): Promise<string> {
  const deviceCode = currentDeviceCode();
  const [series] = await db
    .select({ nextNumber: numberSeries.nextNumber })
    .from(numberSeries)
    .where(
      and(
        eq(numberSeries.businessId, input.businessId),
        eq(numberSeries.docType, input.docType),
        eq(numberSeries.deviceCode, deviceCode),
      ),
    );
  return formatDocumentNumber(deviceCode, series?.nextNumber ?? 1, input.docType);
}
