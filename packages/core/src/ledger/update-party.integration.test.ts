import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createParty } from "./create-party";
import { updateParty } from "./update-party";
import { getPartyBalance } from "./get-party-balance";
import { insertRow } from "../lib/db";

describe("updateParty (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
  });

  it("saves details, credit limit and days; blanks clear them; the balance is untouched", async () => {
    const p = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 500, creditLimit: 1000, creditDays: 15 });
    expect(p).toMatchObject({ creditLimit: 100_000, creditDays: 15 });
    const { before, after } = await updateParty(db, businessId, {
      partyId: p.id,
      name: " Ali Khan ",
      phone: "0300 1234567",
      address: " ",
      creditLimit: 2500,
    });
    expect(before.creditLimit).toBe(100_000);
    expect(after).toMatchObject({ name: "Ali Khan", phone: "0300 1234567", address: null, creditLimit: 250_000, creditDays: null });
    expect(await getPartyBalance(db, { businessId, partyId: p.id })).toBe(50_000);
  });

  it("refuses bad values and another business's party", async () => {
    const p = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    await expect(updateParty(db, businessId, { partyId: p.id, name: "" })).rejects.toThrow("Name is required");
    await expect(updateParty(db, businessId, { partyId: p.id, name: "Ali", creditLimit: -5 })).rejects.toThrow("more than 0");
    await expect(updateParty(db, businessId, { partyId: p.id, name: "Ali", creditDays: 2.5 })).rejects.toThrow("Whole days");
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(updateParty(db, other, { partyId: p.id, name: "X" })).rejects.toThrow("Party not found");
  });

  it("NTN or CNIC: typed with or without dashes, kept in FBR's form; blank clears it; anything else is refused", async () => {
    const p = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0, taxId: " 1234567 8 " });
    expect(p.taxId).toBe("1234567-8");
    const cnic = await updateParty(db, businessId, { partyId: p.id, name: "Ali", taxId: "3520212345671" });
    expect(cnic.after.taxId).toBe("35202-1234567-1");
    expect((await updateParty(db, businessId, { partyId: p.id, name: "Ali", taxId: "" })).after.taxId).toBeNull();
    for (const bad of ["123456", "12345-123456-1", "ABC1234-5", "12345678901234"]) {
      await expect(updateParty(db, businessId, { partyId: p.id, name: "Ali", taxId: bad })).rejects.toThrow("NTN like 1234567-8");
    }
  });
});
