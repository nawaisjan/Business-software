import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, sales } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, updateRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { updateTaxSettings } from "../tax/tax-types";
import {
  FbrNoAnswer,
  pendingFbrBills,
  sendFbrBill,
  sendPendingFbrBills,
  settleStuckFbrBills,
  type FbrSender,
  type FbrStep,
} from "./send";

const VALID = (no: string) =>
  JSON.stringify({
    invoiceNumber: no,
    validationResponse: { statusCode: "00", status: "Valid", invoiceStatuses: [{ itemSNo: "1", statusCode: "00" }] },
  });
const REFUSED = JSON.stringify({ validationResponse: { statusCode: "01", errorCode: "0052", error: "Provide proper HS Code" } });

type Answer = { status: number; body: string } | FbrNoAnswer;

/** A fake FBR: answers per step from a script; records every call and log line. */
function fakeFbr(script: Partial<Record<FbrStep, Answer[]>> = {}, keys: Record<string, string> = {}) {
  const calls: { step: FbrStep; key: string }[] = [];
  const logs: { saleId: string | null; step: FbrStep; outcome: string }[] = [];
  const sender: FbrSender = {
    key: async (businessId) => keys[businessId] ?? null,
    call: async (_env, step, _invoice, key) => {
      calls.push({ step, key });
      const answer = script[step]?.shift() ?? { status: 200, body: VALID("7000007DI1747119701593") };
      if (answer instanceof FbrNoAnswer) throw answer;
      return answer;
    },
    log: async (e) => void logs.push({ saleId: e.saleId, step: e.step, outcome: e.outcome }),
  };
  return { sender, calls, logs };
}

describe("sending bills to FBR (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soapId: string;
  const now = Date.now();

  const sell = (partyId: string | null = null, bizId = businessId, wh = warehouseId, cash = cashId, item = soapId) =>
    createSale(
      db,
      { businessId: bizId, warehouseId: wh, amountReceived: 1180, receivingAccountId: cash },
      { partyId, date: now, channel: "pos", items: [{ itemId: item, qty: 10, unitPrice: 100 }] },
    );
  const saleRow = async (id: string) => (await db.select().from(sales).where(eq(sales.id, id)))[0]!;

  async function shop(name: string) {
    const id = (await insertRow(db, businesses, { name, businessType: "general_store", ntn: "8885801-2", province: "sindh" })).id;
    const wh = (await insertRow(db, warehouses, { businessId: id, name: "Main" })).id;
    const cash = (await insertRow(db, accounts, { businessId: id, name: "Cash", type: "cash" })).id;
    const item = (await insertRow(db, items, { businessId: id, name: "Soap", salePrice: 10000, hsnCode: "3401.1100" })).id;
    await updateTaxSettings(db, id, { salesTaxEnabled: true, pricesIncludeTax: false });
    await updateRow(db, businesses, id, { fbrMode: "live" });
    return { id, wh, cash, item };
  }

  beforeEach(async () => {
    db = await createTestDb();
    ({ id: businessId, wh: warehouseId, cash: cashId, item: soapId } = await shop("Wholesale"));
  });

  it("a sales tax bill of a shop on FBR waits to be sent; other shops' bills don't", async () => {
    expect((await saleRow((await sell()).id)).fbrStatus).toBe("pending");
    await updateRow(db, businesses, businessId, { fbrMode: "sandbox" });
    expect((await saleRow((await sell()).id)).fbrStatus).toBeNull();
    await updateRow(db, businesses, businessId, { fbrMode: "live" });
    await updateTaxSettings(db, businessId, { salesTaxEnabled: false, pricesIncludeTax: false });
    expect((await saleRow((await sell()).id)).fbrStatus).toBeNull();
  });

  it("accepted: checked, then posted once; FBR's number is saved for printing", async () => {
    const sale = await sell();
    const fbr = fakeFbr({}, { [businessId]: "key-1" });
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("sent");
    expect(fbr.calls).toEqual([
      { step: "validate", key: "key-1" },
      { step: "post", key: "key-1" },
    ]);
    expect(await saleRow(sale.id)).toMatchObject({
      fbrStatus: "sent",
      fbrInvoiceNo: "7000007DI1747119701593",
      fbrQrData: "7000007DI1747119701593",
      fbrError: null,
    });
    expect(fbr.logs.map((l) => [l.step, l.outcome])).toEqual([
      ["validate", "accepted"],
      ["post", "accepted"],
    ]);
    // Sent bills are never sent again.
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("sent");
    expect(fbr.calls).toHaveLength(2);
  });

  it("refused when checked: FBR's reason is kept and nothing is posted", async () => {
    const sale = await sell();
    const fbr = fakeFbr({ validate: [{ status: 200, body: REFUSED }] }, { [businessId]: "k" });
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("failed");
    expect(fbr.calls.map((c) => c.step)).toEqual(["validate"]);
    expect((await saleRow(sale.id)).fbrError).toBe("0052: Provide proper HS Code");
  });

  it("missing details fail before FBR is called, in simple words", async () => {
    await updateRow(db, items, soapId, { hsnCode: null });
    const sale = await sell();
    const fbr = fakeFbr({}, { [businessId]: "k" });
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("failed");
    expect(fbr.calls).toEqual([]);
    expect((await saleRow(sale.id)).fbrError).toBe("Add the HS code for Soap (like 1234.5678).");
  });

  it("no key: failed with what to do", async () => {
    const sale = await sell();
    expect(await sendFbrBill(db, businessId, sale.id, fakeFbr().sender)).toBe("failed");
    expect((await saleRow(sale.id)).fbrError).toBe("Add your FBR key in Settings → FBR.");
  });

  it("FBR unreachable or down: the bill waits and is tried again later", async () => {
    const sale = await sell();
    const fbr = fakeFbr(
      { validate: [new FbrNoAnswer("connection refused", false)], post: [{ status: 503, body: "" }] },
      { [businessId]: "k" },
    );
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("pending");
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("pending");
    expect((await saleRow(sale.id)).fbrError).toMatch(/not working/);
    // It waits a while before the next try, then goes.
    expect(await pendingFbrBills(db, { now: Date.now() })).toEqual([]);
    expect(await pendingFbrBills(db, { now: Date.now() + 6 * 60_000 })).toEqual([{ businessId, saleId: sale.id }]);
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("sent");
  });

  it("no answer after posting: unknown, never posted again on its own", async () => {
    const sale = await sell();
    const fbr = fakeFbr({ post: [new FbrNoAnswer("timed out", true)] }, { [businessId]: "k" });
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("unknown");
    expect(await sendPendingFbrBills(db, fbr.sender, { now: Date.now() + 3_600_000 })).toEqual({});
    expect(fbr.calls.filter((c) => c.step === "post")).toHaveLength(1);
    expect((await saleRow(sale.id)).fbrError).toMatch(/Check FBR's portal/);
  });

  it("a bill left half-sent becomes unknown, never resent", async () => {
    const sale = await sell();
    await updateRow(db, sales, sale.id, { fbrStatus: "sending" });
    expect(await settleStuckFbrBills(db, { now: Date.now() })).toBe(0);
    expect(await settleStuckFbrBills(db, { now: Date.now() + 11 * 60_000 })).toBe(1);
    expect((await saleRow(sale.id)).fbrStatus).toBe("unknown");
  });

  it("deleted before it went: dropped, FBR never sees it", async () => {
    const sale = await sell();
    await voidSale(db, { businessId }, sale.id);
    const fbr = fakeFbr({}, { [businessId]: "k" });
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBeNull();
    expect(fbr.calls).toEqual([]);
  });

  it("a shop taken off FBR keeps its waiting bills until it's live again", async () => {
    const sale = await sell();
    await updateRow(db, businesses, businessId, { fbrMode: "off" });
    const fbr = fakeFbr({}, { [businessId]: "k" });
    expect(await sendPendingFbrBills(db, fbr.sender)).toEqual({});
    expect(await sendFbrBill(db, businessId, sale.id, fbr.sender)).toBe("pending");
    expect(fbr.calls).toEqual([]);
  });

  it("each shop uses its own key; one shop's trouble never holds up another's bills", async () => {
    const other = await shop("Retailer");
    const first = await sell();
    const second = await sell(null, other.id, other.wh, other.cash, other.item);
    const fbr = fakeFbr({ validate: [{ status: 401, body: "" }] }, { [businessId]: "key-a", [other.id]: "key-b" });
    expect(await sendPendingFbrBills(db, fbr.sender)).toEqual({ failed: 1, sent: 1 });
    expect((await saleRow(first.id)).fbrError).toMatch(/did not accept the key/);
    expect((await saleRow(second.id)).fbrStatus).toBe("sent");
    expect(fbr.calls.map((c) => c.key)).toEqual(["key-a", "key-b", "key-b"]);
  });

  it("a named customer's details go with the bill", async () => {
    const dealer = (
      await insertRow(db, parties, {
        businessId,
        name: "Dealer",
        type: "customer",
        taxId: "2046004",
        strn: "3277876123456",
        province: "punjab",
      })
    ).id;
    const sale = await sell(dealer);
    let sent: unknown;
    const fbr = fakeFbr({}, { [businessId]: "k" });
    const call = fbr.sender.call;
    fbr.sender.call = async (env, step, invoice, key) => ((sent = invoice), call(env, step, invoice, key));
    await sendFbrBill(db, businessId, sale.id, fbr.sender);
    expect(sent).toMatchObject({
      sellerNTNCNIC: "8885801",
      sellerProvince: "SINDH",
      buyerNTNCNIC: "2046004",
      buyerProvince: "PUNJAB",
      buyerRegistrationType: "Registered",
      items: [{ hsCode: "3401.1100", quantity: 10, valueSalesExcludingST: 1000, salesTaxApplicable: 180, totalValues: 1180 }],
    });
  });
});
