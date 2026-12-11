import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, users, pinLockouts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createUser } from "./create-user";
import { verifyUserPin, PinLockedError, PIN_ATTEMPTS_BEFORE_LOCK } from "./verify-user-pin";
import { listUsers } from "./list-users";
import { insertRow } from "../lib/db";

describe("createUser / verifyUserPin (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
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
    await expect(createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "12" })).rejects.toThrow();
    await expect(createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "abcd" })).rejects.toThrow();
  });
  describe("PIN lockout", () => {
    const t0 = new Date(2026, 0, 1, 10, 0, 0).getTime();

    async function failTimes(userId: string, times: number, at = t0) {
      for (let i = 0; i < times; i++) {
        await verifyUserPin(db, { userId, pin: "9999" }, at).catch(() => undefined);
      }
    }

    it("locks after 5 wrong PINs, refusing even the correct PIN until the lock ends", async () => {
      const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
      await failTimes(user.id, PIN_ATTEMPTS_BEFORE_LOCK - 1);
      await expect(verifyUserPin(db, { userId: user.id, pin: "9999" }, t0)).rejects.toBeInstanceOf(PinLockedError);

      await expect(verifyUserPin(db, { userId: user.id, pin: "1234" }, t0 + 10_000)).rejects.toThrow(/Too many wrong PINs\. Try again in 20 seconds/);
      const ok = await verifyUserPin(db, { userId: user.id, pin: "1234" }, t0 + 30_001);
      expect(ok?.id).toBe(user.id);
    });

    it("doubles the lock for each further wrong PIN, capped at 15 minutes", async () => {
      const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
      await failTimes(user.id, PIN_ATTEMPTS_BEFORE_LOCK); // locked 30 s
      // After the lock, one more wrong PIN → 60 s.
      const after = t0 + 31_000;
      const err = await verifyUserPin(db, { userId: user.id, pin: "9999" }, after).catch((e) => e);
      expect(err).toBeInstanceOf(PinLockedError);
      expect((err as PinLockedError).retryAfterMs).toBe(60_000);

      // Many more failures never exceed 15 minutes.
      let at = after;
      for (let i = 0; i < 10; i++) {
        at += 16 * 60_000;
        await verifyUserPin(db, { userId: user.id, pin: "9999" }, at).catch(() => undefined);
      }
      const capped = await verifyUserPin(db, { userId: user.id, pin: "1234" }, at).catch((e) => e);
      expect((capped as PinLockedError).retryAfterMs).toBe(15 * 60_000);
    });

    it("a correct PIN resets the counter", async () => {
      const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
      await failTimes(user.id, PIN_ATTEMPTS_BEFORE_LOCK - 1);
      expect((await verifyUserPin(db, { userId: user.id, pin: "1234" }, t0))?.id).toBe(user.id);
      // Four more wrong PINs are again allowed without locking.
      for (let i = 0; i < PIN_ATTEMPTS_BEFORE_LOCK - 1; i++) {
        expect(await verifyUserPin(db, { userId: user.id, pin: "9999" }, t0)).toBeNull();
      }
    });

    it("locks per user: another user can still log in", async () => {
      const ali = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
      const sara = await createUser(db, { businessId }, { name: "Sara", role: "owner", pin: "5678" });
      await failTimes(ali.id, PIN_ATTEMPTS_BEFORE_LOCK);
      expect((await verifyUserPin(db, { userId: sara.id, pin: "5678" }, t0))?.id).toBe(sara.id);
    });

    it("keeps lockouts off the synced user record", async () => {
      const user = await createUser(db, { businessId }, { name: "Ali", role: "cashier", pin: "1234" });
      await failTimes(user.id, PIN_ATTEMPTS_BEFORE_LOCK);
      const [after] = await db.select().from(users).where(eq(users.id, user.id));
      expect(after).toMatchObject({ version: 1, updatedAt: user.updatedAt });
      // and a correct PIN after the lock clears the lockout row
      expect((await verifyUserPin(db, { userId: user.id, pin: "1234" }, t0 + 60 * 60_000))?.id).toBe(user.id);
      expect(await db.select().from(pinLockouts)).toEqual([]);
    });
  });
});
