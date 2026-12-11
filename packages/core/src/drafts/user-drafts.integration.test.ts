import { describe, it, expect, beforeEach } from "vitest";
import { businesses, users, userDrafts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getUserDrafts, saveUserDrafts, MAX_DRAFTS_BYTES } from "./user-drafts";
import { insertRow } from "../lib/db";

describe("user drafts (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let ali: string;
  let sara: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" }))!.id;
    const mk = async (name: string) =>
      (await insertRow(db, users, { businessId, name, role: "cashier", pinHash: "x" }))!.id;
    ali = await mk("Ali");
    sara = await mk("Sara");
  });

  it("saves and restores a user's drafts, replacing the previous save", async () => {
    await saveUserDrafts(db, { businessId, userId: ali }, { "sale.lines": [{ itemId: "i1", qty: 2 }] });
    await saveUserDrafts(db, { businessId, userId: ali }, { "sale.lines": [{ itemId: "i1", qty: 3 }], "sale.notes": "x" });
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({ "sale.lines": [{ itemId: "i1", qty: 3 }], "sale.notes": "x" });
    expect((await db.select().from(userDrafts))).toHaveLength(1);
  });

  it("keeps each user's drafts separate", async () => {
    await saveUserDrafts(db, { businessId, userId: ali }, { "pos.lines": [1] });
    expect(await getUserDrafts(db, { businessId, userId: sara })).toEqual({});
  });

  it("an empty save removes the drafts", async () => {
    await saveUserDrafts(db, { businessId, userId: ali }, { "pos.lines": [1] });
    await saveUserDrafts(db, { businessId, userId: ali }, {});
    expect((await db.select().from(userDrafts))).toHaveLength(0);
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({});
  });

  it("ignores drafts from another version or with unreadable data instead of failing", async () => {
    await saveUserDrafts(db, { businessId, userId: ali }, { a: 1 });
    await db.update(userDrafts).set({ version: 999 });
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({});
    await db.update(userDrafts).set({ version: 1, data: "{not json" });
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({});
    await db.update(userDrafts).set({ data: "[1,2]" });
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({});
  });

  it("rejects non-object and oversized payloads without touching saved drafts", async () => {
    await saveUserDrafts(db, { businessId, userId: ali }, { a: 1 });
    await expect(saveUserDrafts(db, { businessId, userId: ali }, [1])).rejects.toThrow("must be an object");
    await expect(saveUserDrafts(db, { businessId, userId: ali }, null)).rejects.toThrow("must be an object");
    await expect(saveUserDrafts(db, { businessId, userId: ali }, { big: "x".repeat(MAX_DRAFTS_BYTES) })).rejects.toThrow("too large");
    expect(await getUserDrafts(db, { businessId, userId: ali })).toEqual({ a: 1 });
  });
});
