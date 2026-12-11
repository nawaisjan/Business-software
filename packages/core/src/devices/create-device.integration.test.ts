import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, type Db } from "../lib/db";
import { createDevice, deviceCode } from "./create-device";

describe("device codes", () => {
  it("count like spreadsheet columns", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(deviceCode)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
});

describe("createDevice (integration)", () => {
  let db: Db;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
  });

  it("gives each new device of a business the first free code", async () => {
    const a = await createDevice(db, { businessId });
    const b = await createDevice(db, { businessId, name: "  Counter 2 " });
    expect([a.code, a.name, b.code, b.name]).toEqual(["A", "Till A", "B", "Counter 2"]);
  });

  it("numbers each business's devices on their own", async () => {
    await createDevice(db, { businessId });
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" })).id;
    expect((await createDevice(db, { businessId: other })).code).toBe("A");
  });
});
