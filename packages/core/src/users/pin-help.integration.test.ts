import { describe, it, expect, beforeEach } from "vitest";
import { createTestDb } from "../test-utils/create-test-db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { hashPin } from "./pin-hash";
import { recoverOwnerPinWithHelp, type PendingPinHelp } from "./manage-pin";
import { askPinHelp, newPinHelpKeys, PIN_HELP_VALID_MS, readPinHelp } from "./pin-help";
import { PIN_ATTEMPTS_BEFORE_LOCK, PinLockedError, verifyUserPin } from "./verify-user-pin";

const keys = newPinHelpKeys();
const now = 1_800_000_000_000;
const details = {
  businessId: crypto.randomUUID(),
  shopName: "Ali Crockery علی",
  ownerName: "Ali",
  till: "Counter (A)",
  askedAt: now,
};

describe("PIN help message", () => {
  it("carries the code and who asked, readable only with our private key", () => {
    const { code, message } = askPinHelp(keys.publicKey, details);
    expect(message).not.toContain(code.replace("-", ""));
    expect(readPinHelp(keys.privateKey, message)).toEqual({ ...details, code });
    expect(() => readPinHelp(newPinHelpKeys().privateKey, message)).toThrow("made for another key");
  });

  it("is read out of a whole chat message, with line breaks and other case", () => {
    const { code, message } = askPinHelp(keys.publicKey, details);
    const pasted = `Salam, I forgot my PIN.\n${message.toLowerCase().replace(/(.{40})/g, "$1\n")}\nThanks`;
    expect(readPinHelp(keys.privateKey, pasted).code).toBe(code);
  });

  it("is new every time, and refuses a changed or cut message or plain text", () => {
    const { message } = askPinHelp(keys.publicKey, details);
    expect(askPinHelp(keys.publicKey, details).message).not.toBe(message);
    const middle = Math.floor(message.length / 2);
    const changed = message.slice(0, middle) + (message[middle] === "A" ? "B" : "A") + message.slice(middle + 1);
    expect(() => readPinHelp(keys.privateKey, changed)).toThrow("missing or changed");
    expect(() => readPinHelp(keys.privateKey, `${message.slice(0, 60)}.`)).toThrow("missing or changed");
    expect(() => readPinHelp(keys.privateKey, message.slice(0, 60))).toThrow("isn't a message from the app");
    expect(() => readPinHelp(keys.privateKey, "I forgot my PIN")).toThrow("isn't a message from the app");
  });
});

describe("a new PIN with our help (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let ownerId: string;
  let code: string;
  let pending: PendingPinHelp;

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
    code = askPinHelp(keys.publicKey, { ...details, businessId }).code;
    pending = { userId: ownerId, codeHash: await hashPin(code), askedAt: now };
  });
  const recover = (typed: string, at = now + 1000, waiting: PendingPinHelp | null = pending) =>
    recoverOwnerPinWithHelp(db, { businessId }, { userId: ownerId, code: typed, newPin: "9999" }, waiting, at);

  it("sets the new PIN and gives a new recovery code, for an owner who never had one", async () => {
    const done = await recover(code.toLowerCase().replace("-", " "));
    expect(done).toMatchObject({ user: { id: ownerId, hasRecoveryCode: true } });
    expect(done!.recoveryCode).toMatch(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
    expect(await verifyUserPin(db, { userId: ownerId, pin: "9999" }, now + 2000)).not.toBeNull();
    expect(await verifyUserPin(db, { userId: ownerId, pin: "4321" }, now + 2000)).toBeNull();
  });

  it("refuses when nothing was asked, for someone else, after a day, or with the clock set back", async () => {
    for (const attempt of [
      () => recover(code, now + 1000, null),
      () => recover(code, now + 1000, { ...pending, userId: "someone-else" }),
      () => recover(code, now + PIN_HELP_VALID_MS + 1),
      () => recover(code, now - 1),
    ])
      await expect(attempt()).rejects.toThrow("too old");
    expect(await verifyUserPin(db, { userId: ownerId, pin: "4321" }, now)).not.toBeNull();
  });

  it("wrong codes lock like wrong PINs, then even the right one waits", async () => {
    for (let i = 1; i < PIN_ATTEMPTS_BEFORE_LOCK; i++) expect(await recover("AAAA-AAAA")).toBeNull();
    await expect(recover("AAAA-AAAA")).rejects.toThrow(PinLockedError);
    await expect(recover(code)).rejects.toThrow(PinLockedError);
  });
});
