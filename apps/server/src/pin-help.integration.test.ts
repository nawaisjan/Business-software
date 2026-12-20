import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@business-suite/core/test-utils";
import { completeOnboarding, createUser, newPinHelpKeys, readPinHelp, type Db } from "@business-suite/core";
import { auditLog } from "@business-suite/db/schema-mysql";
import { createService, type AskedPinHelp, type PlatformHandlers, type Session } from "@business-suite/api/service";
import type { PinHelpRequest } from "@business-suite/api";
import { shop } from "./test-client";

/** "Forgot PIN" with our help, through the shared service as a shop's computer runs it (its file kept in memory here). */
describe("PIN help on a computer (integration)", () => {
  const keys = newPinHelpKeys();
  const platform = {} as PlatformHandlers<null>;
  let db: Db;
  let session: Session;
  let ownerId: string;
  let saved: AskedPinHelp | null;
  let service: ReturnType<typeof createService<null>>;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as Db;
    const { context, owner } = await completeOnboarding(db, shop("Ali Crockery"));
    session = { context, user: null, device: null };
    ownerId = owner.id;
    saved = null;
    service = createService(db, platform, {
      pinHelp: {
        publicKey: keys.publicKey,
        whatsApp: async () => "923001234567",
        read: () => saved,
        write: (asked) => void (saved = asked),
      },
    });
  });
  const ask = (userId = ownerId) => service.call("usersAskPinHelp", session, null, [userId]) as Promise<PinHelpRequest>;
  const recover = (code: string) =>
    service.call("usersRecoverWithHelp", session, null, [{ userId: ownerId, code, newPin: "8888" }]);
  const login = (pin: string) => service.call("usersVerifyPin", session, null, [{ userId: ownerId, pin }]);

  it("the code we read from the message sets a new PIN, once, and doesn't log in", async () => {
    const { message, whatsApp } = await ask();
    expect(whatsApp).toBe("923001234567");
    const { code, ...about } = readPinHelp(keys.privateKey, message);
    expect(about).toMatchObject({ shopName: "Ali Crockery", ownerName: "Aslam", businessId: session.context!.business.id });
    expect(JSON.stringify(saved)).not.toContain(code);

    expect(await recover("AAAA-AAAA")).toBeNull();
    expect(await recover(code.toLowerCase())).toEqual({ recoveryCode: expect.stringMatching(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/) });
    expect(session.user).toBeNull();
    expect(await login("4321")).toBeNull();
    expect(await login("8888")).toMatchObject({ name: "Aslam" });
    await expect(recover(code)).rejects.toThrow("too old");

    const trail = (await db.select().from(auditLog)).map((r) => r.action);
    expect(trail).toEqual(expect.arrayContaining(["auth.pinHelpAsked", "auth.recoveryFailed", "auth.pinRecovered"]));
  });

  it("shows the same message after the app was closed, so our reply still works; a new one once it is too old", async () => {
    const first = await ask();
    expect(await ask()).toEqual(first);
    saved = { ...saved!, askedAt: saved!.askedAt - 25 * 60 * 60_000 };
    const again = await ask();
    expect(again.message).not.toBe(first.message);
    await recover(readPinHelp(keys.privateKey, first.message).code).then((r) => expect(r).toBeNull());
  });

  it("is only for the owner, and only on a shop's own computer", async () => {
    const cashier = await createUser(
      db,
      { businessId: session.context!.business.id },
      { name: "Bilal", role: "cashier", pin: "1111" },
    );
    await expect(ask(cashier.id)).rejects.toThrow("Only the owner");
    const web = createService(db, platform);
    await expect(web.call("usersAskPinHelp", session, null, [ownerId])).rejects.toThrow("not in the browser");
  });
});
