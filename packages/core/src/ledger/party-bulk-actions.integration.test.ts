import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createParty } from "./create-party";
import { deleteParties, restoreParties, setPartiesDetails } from "./party-bulk-actions";
import { listPartiesWithBalance } from "./list-parties-with-balance";
import { importParties } from "../import/import-parties";

describe("party bulk actions (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let otherBusinessId: string;
  let aliId: string;
  let bilalId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    otherBusinessId = (await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" }))!.id;
    aliId = (await createParty(db, { businessId }, { name: "Ali", phone: "03001234567", type: "customer", openingBalance: 0 })).id;
    bilalId = (await createParty(db, { businessId }, { name: "Bilal", type: "customer", openingBalance: 500 })).id;
  });

  const names = async (deleted?: boolean) => (await listPartiesWithBalance(db, { businessId, deleted })).map((p) => p.name);

  it("deletes settled parties and keeps those with a balance", async () => {
    const result = await deleteParties(db, { businessId }, [aliId, bilalId]);
    expect(result.deleted).toEqual([{ id: aliId, name: "Ali" }]);
    expect(result.withBalance).toEqual([{ id: bilalId, name: "Bilal", balance: 50000 }]);
    expect(await names()).toEqual(["Bilal"]);
    expect(await names(true)).toEqual(["Ali"]);
    // Search leaves deleted ones out too.
    expect((await listPartiesWithBalance(db, { businessId, search: "Ali" })).map((p) => p.name)).toEqual([]);
  });

  it("restores deleted parties; active ones count as nothing to restore", async () => {
    await deleteParties(db, { businessId }, [aliId]);
    expect(await restoreParties(db, { businessId }, [aliId, bilalId])).toBe(1);
    expect(await names()).toEqual(["Ali", "Bilal"]);
    expect(await restoreParties(db, { businessId }, [aliId])).toBe(0);
  });

  it("never touches another business's parties", async () => {
    const theirs = (await createParty(db, { businessId: otherBusinessId }, { name: "Zed", type: "customer", openingBalance: 0 })).id;
    expect((await deleteParties(db, { businessId }, [theirs])).deleted).toEqual([]);
    expect(await setPartiesDetails(db, { businessId }, { partyIds: [theirs], area: "Saddar" })).toBe(0);
    expect((await listPartiesWithBalance(db, { businessId: otherBusinessId })).map((p) => [p.name, p.area])).toEqual([["Zed", null]]);
  });

  it("import makes a new party instead of matching a deleted one", async () => {
    await deleteParties(db, { businessId }, [aliId]);
    const result = await importParties(db, businessId, [{ name: "Ali New", phone: "0300-1234567" }], {
      duplicates: "update",
      defaultType: "customer",
    });
    expect(result).toMatchObject({ created: 1, updated: 0 });
    expect(await names()).toEqual(["Ali New", "Bilal"]);
    expect(await names(true)).toEqual(["Ali"]);
  });

  it("sets the area and reminders for many; blank area clears it; deleted ones are left alone", async () => {
    expect(await setPartiesDetails(db, { businessId }, { partyIds: [aliId, bilalId], area: " Saddar ", remindersOff: true })).toBe(2);
    let list = await listPartiesWithBalance(db, { businessId });
    expect(list.map((p) => [p.name, p.area, p.remindersOff])).toEqual([
      ["Ali", "Saddar", true],
      ["Bilal", "Saddar", true],
    ]);
    // Only what's given changes.
    await setPartiesDetails(db, { businessId }, { partyIds: [bilalId], remindersOff: false });
    await setPartiesDetails(db, { businessId }, { partyIds: [aliId], area: "" });
    list = await listPartiesWithBalance(db, { businessId });
    expect(list.map((p) => [p.name, p.area, p.remindersOff])).toEqual([
      ["Ali", null, true],
      ["Bilal", "Saddar", false],
    ]);
    await deleteParties(db, { businessId }, [aliId]);
    expect(await setPartiesDetails(db, { businessId }, { partyIds: [aliId], area: "Gulberg" })).toBe(0);
    await expect(setPartiesDetails(db, { businessId }, { partyIds: [aliId] })).rejects.toThrow("Nothing to change");
  });
});
