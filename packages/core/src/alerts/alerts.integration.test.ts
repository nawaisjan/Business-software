import { describe, it, expect, beforeEach, vi } from "vitest";
import { businesses, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { createSale } from "../invoice/create-sale";
import { createParty } from "../ledger/create-party";
import { recordCheque } from "../ledger/cheques";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";
import { getAlerts, updateAlertSettings } from "./alerts";
import { ALERT_KINDS, parseAlertsOff } from "../validation/alerts.schema";

const DAY = 86_400_000;
const all = [...ALERT_KINDS];

describe("notifications (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
  });

  it("all well: nothing to show", async () => {
    await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 10, minStockAlert: 2 });
    expect(await getAlerts(db, businessId, all)).toEqual({});
  });

  it("low stock, overdue customers and cheques due; each only when asked for", async () => {
    await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 1, minStockAlert: 4 });
    await createItem(db, { businessId, warehouseId }, { name: "Oil", salePrice: 500, purchasePrice: 400, openingStock: 0, minStockAlert: 1 });
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0, creditDays: 7 });
    const rice = await createItem(db, { businessId, warehouseId }, { name: "Rice", salePrice: 300, purchasePrice: 200, openingStock: 50 });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 40 * DAY }); // a credit sale made 40 days ago, 7 days' credit
    await createSale(db, { businessId, warehouseId }, { partyId: ali.id, date: Date.now(), channel: "invoice", items: [{ itemId: rice.id, qty: 1, unitPrice: 300 }] });
    vi.useRealTimers();
    await recordCheque(db, { businessId }, { partyId: ali.id, direction: "in", number: "1", bank: "HBL", amount: 100, chequeDate: Date.now() + 2 * DAY });
    await recordCheque(db, { businessId }, { partyId: ali.id, direction: "in", number: "2", bank: "HBL", amount: 50, chequeDate: Date.now() + 30 * DAY });

    const alerts = await getAlerts(db, businessId, all);
    const ageing = await getReceivablesAgeing(db, businessId, { asOf: Date.now() });
    expect(alerts.lowStock).toEqual({ count: 2, out: 1 });
    expect(alerts.cheques).toEqual({ count: 1, amount: 10000 }); // the post-dated one waits
    expect(alerts.overdue).toEqual({ customers: 1, amount: 30000 });
    expect(ageing.totals.overdue).toBe(30000); // the same as the ageing report

    expect(await getAlerts(db, businessId, ["cheques"])).toEqual({ cheques: alerts.cheques });
    expect(await getAlerts(db, businessId, [])).toEqual({});
  });

  it("the owner switches types off and on; bad types are refused", async () => {
    const off = await updateAlertSettings(db, businessId, { off: ["backup", "low_stock"] });
    expect(parseAlertsOff(off.alertsOff)).toEqual(["low_stock", "backup"]);
    const on = await updateAlertSettings(db, businessId, { off: [] });
    expect(on.alertsOff).toBe("");
    // @ts-expect-error not a notification type
    await expect(updateAlertSettings(db, businessId, { off: ["sms"] })).rejects.toThrow();
    expect(parseAlertsOff("junk,overdue")).toEqual(["overdue"]);
  });
});
