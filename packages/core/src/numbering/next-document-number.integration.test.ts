import { describe, it, expect, beforeEach } from "vitest";
import { runAsWriter } from "@business-suite/db";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, sales } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { nextDocumentNumber, formatDocumentNumber, parseDocumentNumber, skipUsedNumber } from "./next-document-number";
import { insertRow, withTransaction } from "../lib/db";

describe("sequential sale numbers (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cash = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cash!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  function sell(channel: "invoice" | "pos" = "invoice", bizId = businessId, accountId = cashAccountId) {
    return createSale(
      db,
      { businessId: bizId, warehouseId, amountReceived: 500, receivingAccountId: accountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel },
    );
  }

  it("numbers sales A-000001, A-000002, … with POS and invoice sales sharing the device's series", async () => {
    expect((await sell("invoice")).invoiceNumber).toBe("A-000001");
    expect((await sell("pos")).invoiceNumber).toBe("A-000002");
    expect((await sell("invoice")).invoiceNumber).toBe("A-000003");
  });

  it("a failed save doesn't use up a number (no gaps)", async () => {
    await sell();
    // Fails inside the transaction, after the number was taken: no receiving account.
    await expect(
      createSale(
        db,
        { businessId, warehouseId, amountReceived: 100 },
        { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
      ),
    ).rejects.toThrow(/receivingAccountId/);
    expect((await sell()).invoiceNumber).toBe("A-000002");
  });

  it("each business has its own series", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    await sell();
    await sell();
    const otherCash = await insertRow(db, accounts, { businessId: other!.id, name: "Cash", type: "cash" });
    expect((await sell("invoice", other!.id, otherCash!.id)).invoiceNumber).toBe("A-000001");
  });

  it("a voided sale keeps its number; the corrected sale from an edit gets the next one", async () => {
    const first = await sell();
    const replacement = await replaceSale(
      db,
      { businessId, warehouseId, amountReceived: 1000, receivingAccountId: cashAccountId },
      first.id,
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    const firstAfter = (await db.select().from(sales).where(eq(sales.id, first.id)))[0]!;
    expect(firstAfter.invoiceNumber).toBe("A-000001");
    expect(firstAfter.voidedAt).not.toBeNull();
    expect(replacement.invoiceNumber).toBe("A-000002");

    await voidSale(db, { businessId }, replacement.id);
    expect((await sell()).invoiceNumber).toBe("A-000003"); // void never frees a number
  });

  it("keeps an explicitly given number without consuming the series", async () => {
    const imported = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "OLD-77", amountReceived: 500, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    expect(imported.invoiceNumber).toBe("OLD-77");
    expect((await sell()).invoiceNumber).toBe("A-000001");
  });

  it("the database rejects a duplicate sale number within a business", async () => {
    const make = () =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "X-1", amountReceived: 500, receivingAccountId: cashAccountId },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
      );
    await make();
    // SQLite says "UNIQUE constraint failed", MariaDB "Duplicate entry".
    await expect(make()).rejects.toThrow(/UNIQUE|Duplicate entry/);
  });

  it("different devices number independently, so offline tills never collide", async () => {
    // The device comes from the writer context, as the API boundary sets it per request.
    const next = (deviceCode: string) =>
      runAsWriter({ userId: null, deviceCode }, () =>
        withTransaction(db, (tx) => nextDocumentNumber(tx, { businessId, docType: "sale" })),
      );
    const a1 = await next("A");
    const b1 = await next("B");
    const a2 = await next("A");
    expect([a1, b1, a2]).toEqual(["A-000001", "B-000001", "A-000002"]);
  });

  it("goes on after a number that arrived from elsewhere, and never goes back", async () => {
    const arrived = (sequence: number, deviceCode = "A") =>
      withTransaction(db, (tx) => skipUsedNumber(tx, { businessId, docType: "sale", deviceCode, sequence }));
    await arrived(7); // before this device made any
    expect((await sell()).invoiceNumber).toBe("A-000008");
    await arrived(3);
    await arrived(50, "B");
    expect((await sell()).invoiceNumber).toBe("A-000009");
  });

  it("reads a printed number back: its device and place, also one that was given a free number", () => {
    expect(parseDocumentNumber("A-000123", "sale")).toEqual({ deviceCode: "A", sequence: 123 });
    expect(parseDocumentNumber("A-000123-2", "sale")).toEqual({ deviceCode: "A", sequence: 123 });
    expect(parseDocumentNumber("SR-B-000004", "sale_return")).toEqual({ deviceCode: "B", sequence: 4 });
    expect(parseDocumentNumber("SR-B-000004", "sale")).toBeNull();
    expect(parseDocumentNumber("my own number", "sale")).toBeNull();
  });

  it("pads to 6 digits and keeps counting past 999,999", async () => {
    expect(formatDocumentNumber("A", 42)).toBe("A-000042");
    expect(formatDocumentNumber("A", 1_000_000)).toBe("A-1000000");
  });
});
