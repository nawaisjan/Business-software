import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { createUser } from "./create-user";
import { listUsers } from "./list-users";
import { verifyUserPin, PinLockedError, PIN_ATTEMPTS_BEFORE_LOCK } from "./verify-user-pin";
import { changeUserPin, newRecoveryCode, recoverOwnerPin, resetUserPin } from "./manage-pin";

describe("change, reset and recover PINs (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let ownerId: string;
  let firstCode: string;
  const now = 1_000_000;

  beforeEach(async () => {
    db = await createTestDb();
    const shop = await completeOnboarding(db, {
      language: "en",
      businessName: "Shop",
      businessType: "general_store",
      owner: { name: "Aslam", pin: "4321" },
    });
    businessId = shop.context.business.id;
    ownerId = shop.owner.id;
    expect(shop.owner.hasRecoveryCode).toBe(false);
    firstCode = await newRecoveryCode(db, { businessId, userId: ownerId });
  });

  const pinWorks = async (userId: string, pin: string) =>
    (await verifyUserPin(db, { userId, pin }, now + 10 * 60 * 60_000)) !== null;

  it("setup leaves the owner without a code; a code they make is stored only as a hash and no screen ever gets it", async () => {
    expect(firstCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    const [row] = await db.select().from(users).where(eq(users.id, ownerId));
    expect(row!.recoveryCodeHash).toBeTruthy();
    expect(row!.recoveryCodeHash).not.toContain(firstCode.replace(/-/g, ""));
    const [listed] = await listUsers(db, businessId);
    expect(listed).toMatchObject({ hasRecoveryCode: true });
    expect(listed).not.toHaveProperty("recoveryCodeHash");
    expect(listed).not.toHaveProperty("pinHash");
  });

  it("changes your own PIN only with the current one", async () => {
    await expect(changeUserPin(db, { businessId, userId: ownerId }, { currentPin: "0000", newPin: "5555" }, now)).rejects.toThrow(
      "Your current PIN is wrong.",
    );
    await changeUserPin(db, { businessId, userId: ownerId }, { currentPin: "4321", newPin: "5555" }, now);
    expect(await pinWorks(ownerId, "5555")).toBe(true);
    expect(await pinWorks(ownerId, "4321")).toBe(false);
    await expect(changeUserPin(db, { businessId, userId: ownerId }, { currentPin: "5555", newPin: "12" }, now)).rejects.toThrow(
      "PIN must be 4-6 digits",
    );
  });

  it("wrong current PINs count towards the same lock as logins", async () => {
    for (let i = 0; i < PIN_ATTEMPTS_BEFORE_LOCK - 1; i++) {
      await expect(
        changeUserPin(db, { businessId, userId: ownerId }, { currentPin: "0000", newPin: "5555" }, now),
      ).rejects.toThrow("wrong");
    }
    await expect(
      changeUserPin(db, { businessId, userId: ownerId }, { currentPin: "0000", newPin: "5555" }, now),
    ).rejects.toBeInstanceOf(PinLockedError);
    // Even the right PIN waits out the lock.
    await expect(verifyUserPin(db, { userId: ownerId, pin: "4321" }, now + 1000)).rejects.toBeInstanceOf(PinLockedError);
  });

  it("the owner resets a staff member's PIN and clears their lock, but never an owner's", async () => {
    const sara = await createUser(db, { businessId }, { name: "Sara", role: "cashier", pin: "1111" });
    for (let i = 0; i < PIN_ATTEMPTS_BEFORE_LOCK; i++)
      await verifyUserPin(db, { userId: sara.id, pin: "0000" }, now).catch(() => null);
    await expect(verifyUserPin(db, { userId: sara.id, pin: "1111" }, now)).rejects.toBeInstanceOf(PinLockedError);

    await resetUserPin(db, { businessId, actorId: ownerId }, { userId: sara.id, newPin: "2222" });
    expect(await verifyUserPin(db, { userId: sara.id, pin: "2222" }, now)).toMatchObject({ name: "Sara" });

    await expect(resetUserPin(db, { businessId, actorId: ownerId }, { userId: ownerId, newPin: "9999" })).rejects.toThrow(
      "owner's PIN",
    );
    const second = await createUser(db, { businessId }, { name: "Partner", role: "owner", pin: "3333" });
    await expect(resetUserPin(db, { businessId, actorId: ownerId }, { userId: second.id, newPin: "9999" })).rejects.toThrow(
      "owner's PIN",
    );
  });

  it("never reaches staff of another shop", async () => {
    const other = await completeOnboarding(db, {
      language: "en",
      businessName: "Other",
      businessType: "general_store",
      owner: { name: "Zia", pin: "7777" },
    });
    const theirCashier = await createUser(
      db,
      { businessId: other.context.business.id },
      { name: "Kamran", role: "cashier", pin: "1111" },
    );
    await expect(resetUserPin(db, { businessId, actorId: ownerId }, { userId: theirCashier.id, newPin: "2222" })).rejects.toThrow(
      "wasn't found",
    );
    const otherCode = await newRecoveryCode(db, { businessId: other.context.business.id, userId: other.owner.id });
    expect(
      await recoverOwnerPin(db, { businessId }, { userId: other.owner.id, code: otherCode, newPin: "2222" }, now),
    ).toBeNull();
    expect(await pinWorks(other.owner.id, "7777")).toBe(true);
  });

  it("recovers a forgotten owner PIN with the code (any case or spacing), once; a new code replaces it", async () => {
    const typed = firstCode.toLowerCase().replace(/-/g, " ");
    const recovered = await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: typed, newPin: "8888" }, now);
    expect(recovered!.recoveryCode).not.toBe(firstCode);
    expect(recovered!.user).not.toHaveProperty("recoveryCodeHash");
    expect(await pinWorks(ownerId, "8888")).toBe(true);

    // Used up: the old code no longer works; the new one does.
    expect(await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: firstCode, newPin: "1212" }, now)).toBeNull();
    expect(
      await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: recovered!.recoveryCode, newPin: "1212" }, now),
    ).not.toBeNull();
  });

  it("wrong codes lock like wrong PINs, so the code can't be guessed past the PIN lock", async () => {
    for (let i = 0; i < PIN_ATTEMPTS_BEFORE_LOCK - 1; i++) {
      expect(
        await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: "AAAA-AAAA-AAAA-AAAA", newPin: "8888" }, now),
      ).toBeNull();
    }
    await expect(
      recoverOwnerPin(db, { businessId }, { userId: ownerId, code: "not even a code", newPin: "8888" }, now),
    ).rejects.toBeInstanceOf(PinLockedError);
    // The right code waits out the lock too.
    await expect(
      recoverOwnerPin(db, { businessId }, { userId: ownerId, code: firstCode, newPin: "8888" }, now + 1000),
    ).rejects.toBeInstanceOf(PinLockedError);
    expect(
      await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: firstCode, newPin: "8888" }, now + 60 * 60_000),
    ).not.toBeNull();
  });

  it("a new recovery code replaces the old one; staff have no code", async () => {
    const fresh = await newRecoveryCode(db, { businessId, userId: ownerId });
    expect(await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: firstCode, newPin: "8888" }, now)).toBeNull();
    expect(await recoverOwnerPin(db, { businessId }, { userId: ownerId, code: fresh, newPin: "8888" }, now)).not.toBeNull();

    const sara = await createUser(db, { businessId }, { name: "Sara", role: "cashier", pin: "1111" });
    expect(sara.hasRecoveryCode).toBe(false);
    await expect(newRecoveryCode(db, { businessId, userId: sara.id })).rejects.toThrow("Only the owner");
    expect(await recoverOwnerPin(db, { businessId }, { userId: sara.id, code: fresh, newPin: "8888" }, now)).toBeNull();
  });
});
