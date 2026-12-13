import { describe, it, expect, beforeEach } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import {
  accountLedger,
  accounts,
  auditLog,
  businesses,
  items,
  ledgerEvents,
  parties,
  sales,
  stockLedger,
  warehouses,
} from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, updateRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { recordPartyPayment, editPartyPayment } from "../ledger/record-party-payment";
import { reverseJournal } from "./post-journal";
import { getProfitAndLoss } from "./statements";
import { getTrialBalance } from "./trial-balance";
import { checkBooks } from "./post-history";
import { updateBooksSettings } from "./month-lock";
import { redateOldDeletes, redateOldDeletesForAllBusinesses } from "./redate-old-deletes";

const DAY = 86_400_000;
const now = Date.now();
const saleDay = now - 3 * DAY;
const onSaleDay = { start: saleDay - DAY / 2, end: saleDay + DAY / 2 };
const today = { start: now - DAY / 2, end: now + DAY / 2 };

describe("moving deletes made before 2026-12-13 to their own date (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let aliId: string;
  let soapId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    aliId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
  });

  /** A part-paid khata sale three days ago, deleted today the old way: the books undid it today. */
  async function saleDeletedTheOldWay() {
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 100, receivingAccountId: cashId },
      { partyId: aliId, date: saleDay, channel: "invoice", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] },
    );
    const refTypes = ["sale", "payment"];
    for (const r of await db
      .select()
      .from(stockLedger)
      .where(and(inArray(stockLedger.refType, refTypes), eq(stockLedger.refId, sale.id))))
      await insertRow(db, stockLedger, {
        ...r,
        id: undefined,
        changeQty: -r.changeQty,
        valueDelta: -r.valueDelta,
        refType: "reversal",
        refId: r.id,
      });
    for (const table of [ledgerEvents, accountLedger] as const)
      for (const r of await db
        .select()
        .from(table)
        .where(and(inArray(table.refType, refTypes), eq(table.refId, sale.id))))
        await insertRow(db, table, {
          ...r,
          id: undefined,
          amountDelta: -r.amountDelta,
          refType: "reversal",
          refId: r.id,
        } as never);
    await reverseJournal(db, { businessId, date: now, refTypes: ["sale", "sale_payment"], refId: sale.id });
    await updateRow(db, sales, sale.id, { voidedAt: now });
    return sale;
  }
  const salesOn = async () => (await getProfitAndLoss(db, businessId, [onSaleDay, today])).sales.totals;

  it("moves the old undo onto the bill's day: neither day shows the bill; totals and the books' checks unchanged", async () => {
    await saleDeletedTheOldWay();
    expect(await salesOn()).toEqual([30000, -30000]);
    const balances = await getTrialBalance(db, businessId);

    expect(await redateOldDeletes(db, businessId, { dryRun: true })).toBe(1);
    expect(await salesOn()).toEqual([30000, -30000]);
    expect(await redateOldDeletes(db, businessId)).toBe(1);

    expect(await salesOn()).toEqual([0, 0]);
    expect(await getTrialBalance(db, businessId)).toEqual(balances);
    expect(await checkBooks(db, businessId)).toEqual([]);
    const log = await db.select().from(auditLog).where(eq(auditLog.action, "books.redateDeletes"));
    expect(log.map((l) => l.summary)).toEqual(["Moved 1 deleted entry to its own date in the books"]);

    // Once only: running again (another start, another till) adds nothing.
    expect(await redateOldDeletesForAllBusinesses(db)).toEqual({});
    expect(await salesOn()).toEqual([0, 0]);
  });

  it("leaves a closed month alone, and moves nothing that really happened later (an edited payment)", async () => {
    await saleDeletedTheOldWay();
    const paid = await recordPartyPayment(
      db,
      { businessId },
      { partyId: aliId, accountId: cashId, direction: "in", amount: 50, date: saleDay },
    );
    await editPartyPayment(
      db,
      { businessId },
      { entryId: paid.id, partyId: aliId, accountId: cashId, direction: "in", amount: 60, date: now },
    );
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: saleDay + DAY / 2 });
    expect(await redateOldDeletes(db, businessId)).toBe(0);
    expect(await salesOn()).toEqual([30000, -30000]);

    // Reopened: only the deleted sale moves; the edit stays on the day it was made.
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: null, reason: "Fixing" });
    expect(await redateOldDeletes(db, businessId)).toBe(1);
    expect(await salesOn()).toEqual([0, 0]);
  });
});
