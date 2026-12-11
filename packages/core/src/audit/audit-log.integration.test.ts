import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { recordAudit } from "./record-audit";
import { listAuditLog } from "./list-audit-log";
import { getItemSnapshot } from "./get-item-snapshot";
import { insertRow } from "../lib/db";

describe("audit log (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
  });

  it("records who did what with the values involved, and lists newest first", async () => {
    const actor = { id: "u1", name: "Sara" };
    await recordAudit(db, { businessId, actor, deviceCode: "A", action: "sale.void", entityType: "sale", entityId: "s1", summary: "Voided sale A-000001", details: { invoiceNumber: "A-000001", total: 100000 }, at: 1000 });
    await recordAudit(db, { businessId, actor, action: "auth.logout", summary: "Logged out", at: 2000 });

    const rows = await listAuditLog(db, { businessId });
    expect(rows.map((r) => r.action)).toEqual(["auth.logout", "sale.void"]);
    expect(rows[1]).toMatchObject({
      userName: "Sara",
      deviceCode: "A",
      entityType: "sale",
      entityId: "s1",
      summary: "Voided sale A-000001",
      details: { invoiceNumber: "A-000001", total: 100000 },
    });
  });

  it("keeps entries of other businesses out", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    await recordAudit(db, { businessId: other!.id, actor: null, action: "auth.login", summary: "x" });
    expect(await listAuditLog(db, { businessId })).toHaveLength(0);
  });

  it("pages with a cursor and caps the page size", async () => {
    for (let i = 1; i <= 5; i++) await recordAudit(db, { businessId, actor: null, action: "a", summary: `#${i}`, at: i * 1000 });
    const first = await listAuditLog(db, { businessId, limit: 2 });
    expect(first.map((r) => r.summary)).toEqual(["#5", "#4"]);
    const next = await listAuditLog(db, { businessId, limit: 2, before: first[1]! });
    expect(next.map((r) => r.summary)).toEqual(["#3", "#2"]);
    expect(await listAuditLog(db, { businessId, limit: 10_000 })).toHaveLength(5);
  });

  it("never skips rows that share a millisecond across a page boundary", async () => {
    // One operation can write several audit rows in the same millisecond.
    for (let i = 1; i <= 5; i++) await recordAudit(db, { businessId, actor: null, action: "a", summary: `#${i}`, at: 1000 });
    const seen: string[] = [];
    let page = await listAuditLog(db, { businessId, limit: 2 });
    while (page.length > 0) {
      seen.push(...page.map((r) => r.summary));
      page = await listAuditLog(db, { businessId, limit: 2, before: page[page.length - 1]! });
    }
    expect(seen.sort()).toEqual(["#1", "#2", "#3", "#4", "#5"]);
  });

  it("item snapshot gives the current prices (the 'before' values) and is scoped to the business", async () => {
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000, purchasePrice: 30000 });
    expect(await getItemSnapshot(db, businessId, item!.id)).toEqual({ name: "Cup", salePrice: 50000, purchasePrice: 30000, wholesalePrice: null });
    expect(await getItemSnapshot(db, "other-business", item!.id)).toBeNull();
  });
});
