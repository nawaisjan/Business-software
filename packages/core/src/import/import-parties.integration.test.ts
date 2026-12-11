import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { importParties } from "./import-parties";
import { listPartiesWithBalance } from "../ledger/list-parties-with-balance";
import { createParty } from "../ledger/create-party";
import { insertRow } from "../lib/db";

describe("importParties (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
  });
  const all = () => listPartiesWithBalance(db, { businessId });

  it("creates customers and suppliers with opening balances and credit terms; reports bad rows", async () => {
    const result = await importParties(
      db,
      businessId,
      [
        { name: "Ali", phone: "0300-1234567", openingBalance: "1500", creditLimit: 5000, creditDays: 15, taxId: 12345678 },
        { name: "Wholesaler", type: "Supplier", openingBalance: -2000 },
        { name: "", phone: "0311" },
        { name: "Bilal", type: "friend" },
        { name: "Kamran", creditDays: 2.5 },
        { name: "Zain", taxId: "12-34" },
      ],
      { duplicates: "skip", defaultType: "customer" },
    );
    expect(result).toMatchObject({ created: 2, updated: 0, skipped: 0 });
    expect(result.errors.map((e) => [e.row, e.message])).toEqual([
      [3, "Name is required"],
      [4, "Type must be Customer, Supplier or Both"],
      [5, "Credit days must be whole days"],
      [6, "Enter an NTN like 1234567-8 or a CNIC like 12345-1234567-1"],
    ]);
    const parties = await all();
    expect(parties.find((p) => p.name === "Ali")).toMatchObject({ type: "customer", balance: 150_000, creditLimit: 500_000, creditDays: 15, taxId: "1234567-8" });
    expect(parties.find((p) => p.name === "Wholesaler")).toMatchObject({ type: "supplier", balance: -200_000 });
  });

  it("matches by phone (digits only), else by name and type; update never touches the balance", async () => {
    await createParty(db, { businessId }, { name: "Ali Khan", phone: "0300 1234567", type: "customer", openingBalance: 100 });
    await createParty(db, { businessId }, { name: "Sana", type: "customer", openingBalance: 0 });
    const skip = await importParties(
      db,
      businessId,
      [
        { name: "Ali", phone: "03001234567", openingBalance: 999 },
        { name: " sana ", address: "Lahore" },
        { name: "Sana", type: "supplier" }, // a supplier named Sana is someone else
      ],
      { duplicates: "skip", defaultType: "customer" },
    );
    expect(skip).toMatchObject({ created: 1, skipped: 2 });

    const update = await importParties(db, businessId, [{ name: "Ali", phone: "0300-1234567", openingBalance: 999, creditLimit: 3000, taxId: "35202-1234567-1" }], {
      duplicates: "update",
      defaultType: "customer",
    });
    expect(update).toMatchObject({ updated: 1, created: 0 });
    const ali = (await all()).find((p) => p.phone === "0300-1234567")!;
    expect(ali).toMatchObject({ name: "Ali", balance: 10_000, creditLimit: 300_000, taxId: "35202-1234567-1" });
  });

  it("repeated rows in the file are reported; other businesses are never matched", async () => {
    const result = await importParties(
      db,
      businessId,
      [
        { name: "Ali", phone: "0300 1" },
        { name: "Ali B", phone: "03001" },
      ],
      { duplicates: "update", defaultType: "customer" },
    );
    expect(result).toMatchObject({ created: 1, errors: [{ row: 2, message: "Same party as an earlier row in this file" }] });
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    expect((await importParties(db, other, [{ name: "Ali", phone: "03001" }], { duplicates: "skip", defaultType: "customer" })).created).toBe(1);
  });
});

describe("import row parsing", () => {
  it("a blank name cell is missing, not the word 'undefined'", async () => {
    const { importPartyRowSchema, importItemRowSchema } = await import("../validation/import.schema");
    expect(importPartyRowSchema.safeParse({ phone: "0303" }).error?.issues[0]?.message).toBe("Name is required");
    expect(importItemRowSchema.safeParse({ salePrice: 5 }).error?.issues[0]?.message).toBe("Name is required");
    expect(importItemRowSchema.parse({ name: 555, salePrice: "5" })).toMatchObject({ name: "555", salePrice: 5 });
  });
  it("phone numbers match however they're written, and Excel's lost 0 comes back", async () => {
    const { phoneKey } = await import("./match-key");
    const { importPartyRowSchema } = await import("../validation/import.schema");
    for (const p of ["03015551111", "3015551111", "+92 301 5551111", "0092-301-5551111", "0301 555 1111"]) expect(phoneKey(p)).toBe("03015551111");
    expect(importPartyRowSchema.parse({ name: "A", phone: 3015551111 }).phone).toBe("03015551111");
  });
});
