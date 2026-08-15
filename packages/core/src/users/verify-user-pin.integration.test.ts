import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createUser } from "./create-user";
import { verifyUserPin } from "./verify-user-pin";
import { listUsers } from "./list-users";

describe("createUser / verifyUserPin (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
  });

  it("logs in with the correct PIN and rejects the wrong one", async () => {
    const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });

    const success = await verifyUserPin(db, { userId: user.id, pin: "1234" });
    expect(success?.id).toBe(user.id);

    const failure = await verifyUserPin(db, { userId: user.id, pin: "9999" });
    expect(failure).toBeNull();
  });

  it("never returns pinHash from createUser or listUsers", async () => {
    const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
    expect(user).not.toHaveProperty("pinHash");

    const users = await listUsers(db, businessId);
    expect(users[0]).not.toHaveProperty("pinHash");
  });

  it("rejects a PIN check for a user that doesn't exist", async () => {
    const result = await verifyUserPin(db, { userId: "not-a-real-id", pin: "1234" });
    expect(result).toBeNull();
  });

  it("rejects a non-numeric or wrong-length PIN at creation time", async () => {
    await expect(
      createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "12" }),
    ).rejects.toThrow();
    await expect(
      createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "abcd" }),
    ).rejects.toThrow();
  });
});
