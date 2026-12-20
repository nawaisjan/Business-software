import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, like } from "drizzle-orm";
import { createTestDb } from "@business-suite/core/test-utils";
import { auditLog } from "@business-suite/db/schema-mysql";
import { pairingCodes, authSessions, linkRequests } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { buildServer } from "./app";
import { authenticate, SESSION_IDLE_MS } from "./auth";
import { PASSWORD_ATTEMPTS_BEFORE_LOCK } from "./lockout";
import { hashToken } from "./tokens";
import { AUTH_ERROR_CODES } from "@business-suite/api";
import { shop, testClient, type Creds } from "./test-client";

describe("server (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
  });
  afterEach(() => app.close());

  const { post, auth, api, result, signUp, pairTill } = testClient(() => app);

  async function addCashier(owner: { device: string; session: string }) {
    return result("usersCreate", [{ name: "Bilal", role: "cashier", pin: "1111" }], owner) as Promise<{ id: string }>;
  }

  describe("sign-up", () => {
    it("creates the shop, the owner's login and this browser as device A, signed in", async () => {
      const creds = await signUp();
      expect(creds.device).toMatchObject({ code: "A", name: "Web browser" });
      expect(creds.user).toMatchObject({ name: "Aslam", role: "owner" });
      expect(creds.user).not.toHaveProperty("pinHash");
      const status = await result("onboardingGetStatus", [], { device: creds.deviceToken });
      expect(status.business.name).toBe("Al-Karam Medical Store");
      expect(await result("dashboardSummary", [], { device: creds.deviceToken, session: creds.sessionToken })).toBeTruthy();
    });

    it("treats 0300…, +92 300… and 92300… as the same login, and emails in any case", async () => {
      await signUp("0300-1234567");
      for (const login of ["+92 300 1234567", "923001234567"]) {
        const res = await post("/auth/sign-up", { login, password: "secret-pass", onboarding: shop("Other") });
        expect(res.statusCode).toBe(409);
      }
      await signUp("Owner@Shop.pk");
      expect(
        (await post("/auth/sign-up", { login: "owner@shop.PK ", password: "secret-pass", onboarding: shop("X") })).statusCode,
      ).toBe(409);
    });

    it("refuses a login that is neither a phone nor an email, a short password, and a missing shop", async () => {
      expect((await post("/auth/sign-up", { login: "aslam", password: "secret-pass", onboarding: shop("X") })).statusCode).toBe(
        400,
      );
      const short = await post("/auth/sign-up", { login: "0300-1234567", password: "short", onboarding: shop("X") });
      expect([short.statusCode, short.json().error]).toEqual([400, "Use at least 8 characters for the password."]);
      expect((await post("/auth/sign-up", { login: "0300-1234567", password: "secret-pass" })).statusCode).toBe(400);
    });
  });

  describe("sign-in", () => {
    it("signs in with phone or email; wrong password and unknown login read the same", async () => {
      await signUp("0300-1234567");
      const ok = await post("/auth/sign-in", { login: "03001234567", password: "secret-pass" });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ device: { code: "B" }, user: { role: "owner" } });
      const wrong = await post("/auth/sign-in", { login: "03001234567", password: "nope-nope" });
      const unknown = await post("/auth/sign-in", { login: "03119999999", password: "nope-nope" });
      expect([wrong.statusCode, unknown.statusCode]).toEqual([401, 401]);
      expect(wrong.json().error).toBe(unknown.json().error);
    });

    it("keeps an existing device of the same business instead of adding one", async () => {
      const creds = await signUp();
      const res = await post(
        "/auth/sign-in",
        { login: "03001234567", password: "secret-pass" },
        auth({ device: creds.deviceToken }),
      );
      expect(res.json().device.code).toBe("A");
      expect(res.json().deviceToken).toBeUndefined();
    });

    it("locks the login after repeated wrong passwords, even for the right one", async () => {
      await signUp();
      const statuses = [];
      for (let i = 0; i < PASSWORD_ATTEMPTS_BEFORE_LOCK; i++) {
        statuses.push((await post("/auth/sign-in", { login: "03001234567", password: "wrong-pass" })).statusCode);
      }
      expect(statuses).toEqual([401, 401, 401, 401, 423]);
      const right = await post("/auth/sign-in", { login: "03001234567", password: "secret-pass" });
      expect([right.statusCode, right.json().error]).toEqual([423, expect.stringMatching(/Too many wrong passwords/)]);
    });
  });

  describe("tenancy and access", () => {
    it("needs a valid device token for every API call", async () => {
      expect((await api("usersList", [], {})).statusCode).toBe(401);
      expect((await api("usersList", [], { device: "made-up" })).statusCode).toBe(401);
    });

    it("keeps each shop's data to its own devices, whatever the request says", async () => {
      const a = await signUp("0300-1111111", "Shop A");
      const b = await signUp("0300-2222222", "Shop B");
      await result("partiesCreate", [{ name: "B's customer", type: "customer", openingBalance: 0 }], {
        device: b.deviceToken,
        session: b.sessionToken,
      });
      const aParties = await result("partiesList", [], { device: a.deviceToken, session: a.sessionToken });
      expect(aParties).toEqual([]);
      // A session token only works on the device it was issued to.
      const crossed = await api("partiesList", [], { device: a.deviceToken, session: b.sessionToken });
      expect(crossed.statusCode).toBe(403);
    });

    it("checks the same permissions as the desktop and hides costs from cashiers", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      await result("itemsCreate", [{ name: "Panadol", salePrice: 35, purchasePrice: 25, openingStock: 10 }], o);
      const cashier = await addCashier(o);

      const login = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const cashierSession = login.headers["x-session-token"] as string;
      expect(login.json().result).toMatchObject({ name: "Bilal", role: "cashier" });
      const c = { device: owner.deviceToken, session: cashierSession };

      const [item] = await result("itemsList", [], c);
      expect([item.purchasePrice, item.averageCost]).toEqual([null, null]);
      const refused = await api("reportsProfit", [0, Date.now()], c);
      expect(refused.statusCode).toBe(403);
      const denied = await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"));
      expect(denied).toHaveLength(1);
      expect((await api("reportsProfit", [0, Date.now()], { device: owner.deviceToken })).statusCode).toBe(403);
    });

    it("notifications: a cashier gets what their role allows; the owner's switch hides a type for everyone, and is logged", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 1, minStockAlert: 5 }], o);
      const party = await result("partiesCreate", [{ name: "Ali", type: "customer", openingBalance: 0 }], o);
      await result(
        "chequesRecord",
        [{ partyId: party.id, direction: "in", number: "7", bank: "HBL", amount: 100, chequeDate: Date.now() + 86_400_000 }],
        o,
      );
      const cashier = await addCashier(o);
      const login = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const c = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };

      expect(await result("alertsList", [], c)).toEqual({ lowStock: { count: 1, out: 0 }, cheques: { count: 1, amount: 10000 } });
      expect((await api("settingsUpdateAlerts", [{ off: ["low_stock"] }], c)).statusCode).toBe(403);
      await result("settingsUpdateAlerts", [{ off: ["low_stock"] }], o);
      expect(await result("alertsList", [], c)).toEqual({ cheques: { count: 1, amount: 10000 } });
      const logged = await db.select().from(auditLog).where(eq(auditLog.summary, "Changed which notifications show"));
      expect(logged).toHaveLength(1);
    });

    it("notifications: a stock keeper gets stock alerts only, no money, and nothing is logged as refused", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 1, minStockAlert: 5 }], o);
      const party = await result("partiesCreate", [{ name: "Ali", type: "customer", openingBalance: 0 }], o);
      await result(
        "chequesRecord",
        [{ partyId: party.id, direction: "in", number: "7", bank: "HBL", amount: 100, chequeDate: Date.now() + 86_400_000 }],
        o,
      );
      const keeper = await result("usersCreate", [{ name: "Asif", role: "stock_keeper", pin: "2222" }], o);
      const login = await api("usersVerifyPin", [{ userId: keeper.id, pin: "2222" }], { device: owner.deviceToken });
      const k = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };

      expect(await result("alertsList", [], k)).toEqual({ lowStock: { count: 1, out: 0 } });
      expect(await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"))).toHaveLength(0);
      // Still only for someone who has logged in.
      expect((await api("alertsList", [], { device: owner.deviceToken })).statusCode).toBe(403);
    });

    it("refuses a cashier's discount or lower price, logs it, and lets the owner give one", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35 }], o);
      const cashier = await addCashier(o);
      const login = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const c = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };
      const cash = (await result("accountsList", [], o)).find((a: { type: string }) => a.type === "cash");
      // Paid in full in cash (a walk-in can't buy on credit).
      const sale = (extra: object) => [
        {
          partyId: null,
          date: Date.now(),
          channel: "pos",
          items: [{ itemId: item.id, qty: 1, unitPrice: 35 }],
          payments: [{ accountId: cash.id, amount: 100 }],
          ...extra,
        },
      ];

      expect((await api("salesCreate", sale({ discountFlat: 5 }), c)).statusCode).toBe(403);
      expect((await api("salesCreate", sale({ discountPercent: 10 }), c)).statusCode).toBe(403);
      expect((await api("salesCreate", sale({ items: [{ itemId: item.id, qty: 1, unitPrice: 30 }] }), c)).statusCode).toBe(403);
      const denied = await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"));
      expect(denied).toHaveLength(3);
      // The item's price, or more than it, is not a discount.
      const rung = await result("salesCreate", sale({}), c);
      // The bill prints who rang the sale up.
      expect((await result("salesGetDetail", [rung.id], o)).cashierName).toBe("Bilal");
      expect((await api("salesCreate", sale({ items: [{ itemId: item.id, qty: 1, unitPrice: 40 }] }), c)).statusCode).toBe(200);
      expect((await result("salesCreate", sale({ discountFlat: 5 }), o)).total).toBe(3000);

      // The Sales page: a cashier sees only their own sales from today, whatever the request asks for.
      await result("salesCreate", sale({ date: Date.now() - 3 * 86_400_000 }), c);
      const all = [0, Date.now() + 86_400_000];
      expect((await result("salesList", all, o)).count).toBe(4);
      const own = await result("salesList", [...all, { createdBy: owner.user!.id, businessId: "another-shop" }], c);
      expect(own.rows.map((r: { id: string }) => r.id)).toContain(rung.id);
      expect(own.count).toBe(2);
      // The owner's Staff filter: only what that person rang up, on any day.
      expect((await result("salesList", [...all, { createdBy: cashier.id }], o)).count).toBe(3);
      expect((await result("salesList", [...all, { createdBy: owner.user!.id }], o)).count).toBe(1);
    });

    it("a stock keeper records a supplier's bill on credit and returns stock to the khata, but can't pay or take cash back", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35 }], o);
      const supplier = await result("partiesCreate", [{ name: "Hamid Traders", type: "supplier", openingBalance: 0 }], o);
      const keeper = await result("usersCreate", [{ name: "Asif", role: "stock_keeper", pin: "2222" }], o);
      const login = await api("usersVerifyPin", [{ userId: keeper.id, pin: "2222" }], { device: owner.deviceToken });
      const k = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };
      const bill = (extra: object) => [
        { partyId: supplier.id, date: Date.now(), items: [{ itemId: item.id, qty: 10, unitCost: 20 }], ...extra },
      ];

      expect((await api("purchasesCreate", bill({ amountPaid: 200 }), k)).statusCode).toBe(403);
      const purchase = await result("purchasesCreate", bill({}), k);
      expect(purchase.total).toBe(20000);
      const line = (await result("purchasesGetReturnable", [purchase.id], k)).lines[0];
      const back = (refundMethod: string) => [
        { purchaseId: purchase.id, date: Date.now(), lines: [{ purchaseItemId: line.purchaseItemId, qty: 1 }], refundMethod },
      ];
      expect((await api("purchasesCreateReturn", back("cash"), k)).statusCode).toBe(403);
      expect((await api("purchasesCreateReturn", back("khata"), k)).statusCode).toBe(200);
      // Selling is not their job.
      const cash = (await result("accountsList", [], o)).find((a: { type: string }) => a.type === "cash");
      const sale = [
        {
          partyId: null,
          date: Date.now(),
          channel: "pos",
          items: [{ itemId: item.id, qty: 1, unitPrice: 35 }],
          payments: [{ accountId: cash.id, amount: 35 }],
        },
      ];
      expect((await api("salesCreate", sale, k)).statusCode).toBe(403);
      // The owner pays the supplier when buying.
      expect((await api("purchasesCreate", bill({ amountPaid: 200 }), o)).statusCode).toBe(200);
      const denied = await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"));
      expect(denied).toHaveLength(3);
    });

    it("khata: a cashier records payments and cheques, but can't discount, clear or bounce; the owner can, and it's logged", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const party = await result("partiesCreate", [{ name: "Ali", type: "both", openingBalance: 1000, area: "Saddar" }], o);
      const cashier = await addCashier(o);
      const login = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const c = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };
      const cash = (await result("accountsList", [], o)).find((a: { type: string }) => a.type === "cash");
      const pay = (extra: object) => [
        { partyId: party.id, accountId: cash.id, direction: "in", amount: 900, date: Date.now(), ...extra },
      ];

      expect((await api("partiesRecordPayment", pay({ discount: 100 }), c)).statusCode).toBe(403);
      expect((await api("partiesRecordPayment", pay({}), c)).statusCode).toBe(200);
      const cheque = await result(
        "chequesRecord",
        [{ partyId: party.id, direction: "in", number: "77", bank: "HBL", amount: 100, chequeDate: Date.now() - 1000 }],
        c,
      );
      expect((await api("chequesClear", [{ chequeId: cheque.id, accountId: cash.id, date: Date.now() }], c)).statusCode).toBe(
        403,
      );
      expect((await api("chequesBounce", [{ chequeId: cheque.id, date: Date.now() }], c)).statusCode).toBe(403);
      expect((await api("chequesCancel", [cheque.id], c)).statusCode).toBe(403);
      expect(await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"))).toHaveLength(4);
      expect(await result("partiesAreas", [], c)).toEqual(["Saddar"]);

      // The owner settles the rest with the cheque; the khata reaches zero on clearing only.
      expect((await result("partiesList", [], o))[0].balance).toBe(10_000);
      await result("chequesClear", [{ chequeId: cheque.id, accountId: cash.id, date: Date.now() }], o);
      expect((await result("partiesList", [], o))[0].balance).toBe(0);
      expect((await db.select().from(auditLog).where(eq(auditLog.action, "cheque.clear"))).map((a) => a.entityId)).toEqual([
        cheque.id,
      ]);
      // The shop's pictures: only the two known kinds can be asked for.
      expect((await api("businessGetImage", ["paymentQr"], o)).statusCode).toBe(200);
      expect((await api("businessGetImage", ["name"], o)).statusCode).not.toBe(200);
    });

    it("records the values before a bulk edit in the activity log", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 0 }], o);
      await result("itemsBulkUpdate", [[{ itemId: item.id, salePrice: 40 }]], o);
      const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "items.bulkUpdate"));
      expect(JSON.parse(entry!.details!).before).toEqual([
        expect.objectContaining({ itemId: item.id, name: "Panadol", salePrice: 3500 }),
      ]);
    });

    it("signs out: the session stops working", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      await result("authLogout", [], o);
      expect((await api("partiesList", [], o)).statusCode).toBe(403);
    });

    it("locks PIN logins on the device after repeated wrong PINs", async () => {
      const owner = await signUp();
      const cashier = await addCashier({ device: owner.deviceToken, session: owner.sessionToken });
      const statuses = [];
      for (let i = 0; i < 5; i++)
        statuses.push(
          (await api("usersVerifyPin", [{ userId: cashier.id, pin: "9999" }], { device: owner.deviceToken })).statusCode,
        );
      expect(statuses).toEqual([200, 200, 200, 200, 423]);
    });

    it("ends an idle session after 12 hours", async () => {
      const owner = await signUp();
      const now = Date.now();
      expect((await authenticate(db, owner.deviceToken, owner.sessionToken, now))?.user?.role).toBe("owner");
      expect((await authenticate(db, owner.deviceToken, owner.sessionToken, now + SESSION_IDLE_MS + 1))?.user).toBeNull();
      await db
        .update(authSessions)
        .set({ expiresAt: now - 1 })
        .where(eq(authSessions.tokenHash, hashToken(owner.sessionToken)));
      expect((await authenticate(db, owner.deviceToken, owner.sessionToken, now))?.user).toBeNull();
    });
  });

  describe("pairing a till", () => {
    it("adds a device with the next code; the code works once; the till sells under its own numbers", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const { code } = (await post("/auth/pairing-codes", { pin: "4321" }, auth(o))).json();
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      const paired = await post("/auth/pair", { code: code.toLowerCase().replace("-", " "), deviceName: "Counter 2" });
      expect(paired.statusCode, paired.body).toBe(200);
      const till: Creds = paired.json();
      expect([till.device.code, till.device.name, till.user]).toEqual(["B", "Counter 2", null]);
      expect((await post("/auth/pair", { code })).statusCode).toBe(400);

      // Staff log in on the till with their PIN, and its sales are numbered B-…
      const [ownerUser] = await result("usersList", [], { device: till.deviceToken });
      const pin = await api("usersVerifyPin", [{ userId: ownerUser.id, pin: "4321" }], { device: till.deviceToken });
      const t = { device: till.deviceToken!, session: pin.headers["x-session-token"] as string };
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 10 }], t);
      const sale = await result(
        "salesCreate",
        [
          {
            partyId: null,
            date: Date.now(),
            channel: "pos",
            items: [{ itemId: item.id, qty: 1, unitPrice: 35 }],
            payments: [{ accountId: till.context.cashAccountId, amount: 35 }],
          },
        ],
        t,
      );
      expect(sale.invoiceNumber).toBe("B-000001");
    });

    it("refuses expired codes, made-up codes, and codes from anyone but the owner", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const { code } = (await post("/auth/pairing-codes", { pin: "4321" }, auth(o))).json();
      await db
        .update(pairingCodes)
        .set({ expiresAt: Date.now() - 1 })
        .where(eq(pairingCodes.codeHash, hashToken(code)));
      expect((await post("/auth/pair", { code })).statusCode).toBe(400);
      expect((await post("/auth/pair", { code: "AAAA-AAAA" })).statusCode).toBe(400);
      expect((await post("/auth/pair", { code: "0000-0000" })).statusCode).toBe(400);

      const cashier = await addCashier(o);
      const pin = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const asCashier = auth({ device: owner.deviceToken, session: pin.headers["x-session-token"] as string });
      expect((await post("/auth/pairing-codes", { pin: "4321" }, asCashier)).statusCode).toBe(403);
    });

    it("lets the owner see and remove devices; a removed device is signed out everywhere", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const { code } = (await post("/auth/pairing-codes", { pin: "4321" }, auth(o))).json();
      const till: Creds = (await post("/auth/pair", { code })).json();

      const list = (await app.inject({ method: "GET", url: "/auth/devices", headers: auth(o) })).json();
      expect(list.map((d: { code: string; revoked: boolean }) => [d.code, d.revoked])).toEqual([
        ["A", false],
        ["B", false],
      ]);
      expect((await post(`/auth/devices/${owner.device.id}/revoke`, {}, auth(o))).statusCode).toBe(400);
      expect((await post(`/auth/devices/${till.device.id}/revoke`, {}, auth(o))).statusCode).toBe(200);
      expect((await api("usersList", [], { device: till.deviceToken })).statusCode).toBe(401);
    });
  });

  describe("abuse", () => {
    it("limits sign-in, sign-up and pairing attempts per IP", async () => {
      const limited = await buildServer({ db, authRateLimit: 3 });
      const statuses = [];
      for (let i = 0; i < 4; i++) {
        statuses.push((await limited.inject({ method: "POST", url: "/auth/pair", payload: { code: "AAAA-AAAA" } })).statusCode);
      }
      await limited.close();
      expect(statuses).toEqual([400, 400, 400, 429]);
    });
  });

  describe("PINs", () => {
    it("a new owner has no recovery code until they make one; it recovers a forgotten PIN on any device, without logging in", async () => {
      const owner = await signUp();
      expect(owner.user).toMatchObject({ hasRecoveryCode: false });
      const code: string = await result("usersNewRecoveryCode", [], { device: owner.deviceToken, session: owner.sessionToken });
      expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
      const anyone = { device: owner.deviceToken };
      const wrong = await result(
        "usersRecoverPin",
        [{ userId: owner.user!.id, code: "AAAA-AAAA-AAAA-AAAA", newPin: "8888" }],
        anyone,
      );
      expect(wrong).toBeNull();
      const recovered = await api("usersRecoverPin", [{ userId: owner.user!.id, code, newPin: "8888" }], anyone);
      expect(recovered.json().result.recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
      expect(recovered.headers["x-session-token"]).toBeUndefined();
      expect((await result("usersVerifyPin", [{ userId: owner.user!.id, pin: "8888" }], anyone)).name).toBe("Aslam");
      const trail = (await db.select().from(auditLog)).map((r) => r.action);
      expect(trail).toEqual(expect.arrayContaining(["auth.recoveryFailed", "auth.pinRecovered"]));
    });

    it("the owner's online password replaces a forgotten PIN, without logging in; wrong passwords lock it", async () => {
      const owner = await signUp();
      const anyone = { device: owner.deviceToken };
      const cashier = await addCashier({ device: owner.deviceToken, session: owner.sessionToken });
      const replace = (password: string, newPin = "8888", as: { device?: string } = anyone, userId = owner.user!.id) =>
        post("/auth/owner-pin", { userId, password, newPin }, auth(as));
      expect((await replace("secret-pass", "8888", anyone, cashier.id)).statusCode).toBe(400);
      expect((await replace("secret-pass", "8888", anyone, crypto.randomUUID())).statusCode).toBe(400);
      expect((await replace("secret-pass", "8888", {})).statusCode).toBe(401); // not from a browser of the shop
      expect((await replace("secret-pass", "12")).statusCode).toBe(400);
      const wrong = await replace("not-it-at-all");
      expect(wrong.json()).toEqual({ error: "That password isn't right." }); // no code: the browser stays signed in

      const replaced = await replace("secret-pass");
      expect(replaced.statusCode, replaced.body).toBe(200);
      expect(replaced.json().recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
      expect(replaced.headers["x-session-token"]).toBeUndefined();
      expect(await result("usersVerifyPin", [{ userId: owner.user!.id, pin: "4321" }], anyone)).toBeNull();
      expect((await result("usersVerifyPin", [{ userId: owner.user!.id, pin: "8888" }], anyone)).name).toBe("Aslam");

      for (let i = 0; i < 5; i++) await replace("not-it-at-all");
      expect((await replace("secret-pass")).statusCode).toBe(423);
      const trail = (await db.select().from(auditLog)).map((r) => r.summary);
      expect(trail).toContain("Aslam set a new PIN with the online password");
    });

    it("only the owner resets staff PINs or makes a recovery code; everyone changes their own", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const cashier = await addCashier(o);
      const login = await api("usersVerifyPin", [{ userId: cashier.id, pin: "1111" }], { device: owner.deviceToken });
      const c = { device: owner.deviceToken, session: login.headers["x-session-token"] as string };

      expect((await api("usersResetPin", [{ userId: owner.user!.id, newPin: "9999" }], c)).statusCode).toBe(403);
      expect((await api("usersNewRecoveryCode", [], c)).statusCode).toBe(403);
      expect(
        (await api("usersChangePin", [{ currentPin: "1111", newPin: "2468" }], { device: owner.deviceToken })).statusCode,
      ).toBe(403);
      expect((await result("usersChangePin", [{ currentPin: "1111", newPin: "2468" }], c)).name).toBe("Bilal");

      expect((await result("usersResetPin", [{ userId: cashier.id, newPin: "1357" }], o)).name).toBe("Bilal");
      expect((await result("usersVerifyPin", [{ userId: cashier.id, pin: "1357" }], { device: owner.deviceToken })).name).toBe(
        "Bilal",
      );
      expect(await result("usersNewRecoveryCode", [], o)).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    });
  });

  describe("branches", () => {
    /** Lahore (the renamed main branch) and Karachi, with a till moved to Karachi and Bilal working at Lahore. */
    async function twoBranches() {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      const [main] = await result("branchesList", [], o);
      await result("branchesUpdate", [{ id: main.id, name: "Lahore", address: "Liberty Market" }], o);
      const karachi = await result("branchesCreate", [{ name: "Karachi", address: "Tariq Road", phone: "021-1111111" }], o);
      const bilal = await result("usersCreate", [{ name: "Bilal", role: "cashier", pin: "1111", branchId: main.id }], o);
      const till = await pairTill(o, "Karachi counter");
      await result("devicesSetBranch", [{ deviceId: till.device.id, branchId: karachi.id }], o);
      const branches = await result("branchesList", [], o);
      const lahore = branches.find((b: { id: string }) => b.id === main.id);
      return { o, owner, till, bilal, lahore, karachi: branches.find((b: { id: string }) => b.id === karachi.id) };
    }
    const loginOn = async (device: string, userId: string, pin: string) => {
      const res = await api("usersVerifyPin", [{ userId, pin }], { device });
      expect(res.statusCode, res.body).toBe(200);
      return { device, session: res.headers["x-session-token"] as string };
    };

    it("a till moved to Karachi sells from Karachi's drawer; Lahore staff can't log in there and Lahore's cash isn't offered", async () => {
      const { o, owner, till, bilal, lahore, karachi } = await twoBranches();
      const status = await result("onboardingGetStatus", [], { device: till.deviceToken });
      expect([status.branch.name, status.branchCount, status.cashAccountId]).toEqual(["Karachi", 2, karachi.cashAccountId]);

      // A cashier needs a branch once there are two.
      const noBranch = await api("usersCreate", [{ name: "Sana", role: "cashier", pin: "5555" }], o);
      expect([noBranch.statusCode, noBranch.json().error]).toEqual([400, "Choose the branch this person works at."]);

      const refused = await api("usersVerifyPin", [{ userId: bilal.id, pin: "1111" }], { device: till.deviceToken });
      expect([refused.statusCode, refused.json().error]).toEqual([400, "Bilal works at Lahore. This till is at Karachi."]);
      expect(refused.headers["x-session-token"]).toBeUndefined();
      const failed = await db.select().from(auditLog).where(eq(auditLog.action, "auth.loginFailed"));
      expect(failed.map((r) => r.summary)).toEqual(["Bilal works at Lahore. This till is at Karachi."]);

      // The owner works anywhere; at Karachi only Karachi's cash and the shared bank are offered.
      const t = await loginOn(till.deviceToken, owner.user!.id, "4321");
      await result("accountsCreate", [{ name: "Meezan", type: "bank", openingBalance: 0 }], o);
      const offered = (await result("accountsList", [{ forPayments: true }], t)).map((a: { id: string }) => a.id);
      expect(offered).toContain(karachi.cashAccountId);
      expect(offered).not.toContain(lahore.cashAccountId);
      expect(await result("accountsList", [{ forPayments: true }], o)).not.toContainEqual(
        expect.objectContaining({ id: karachi.cashAccountId }),
      );
      const item = await result("itemsCreate", [{ name: "Dinner plate", salePrice: 500 }], o);
      const sale = (accountId: string) => [
        {
          partyId: null,
          date: Date.now(),
          channel: "pos",
          items: [{ itemId: item.id, qty: 1, unitPrice: 500 }],
          payments: [{ accountId, amount: 500 }],
        },
      ];
      const wrongDrawer = await api("salesCreate", sale(lahore.cashAccountId), t);
      expect([wrongDrawer.statusCode, wrongDrawer.json().error], wrongDrawer.body).toEqual([
        400,
        "Cash In Hand is another branch's cash. Use this branch's cash or a bank account.",
      ]);
      expect((await api("salesCreate", sale(karachi.cashAccountId), t)).statusCode).toBe(200);
    });

    it("a branch manager runs their own branch's godowns but not other branches, tills or new branches", async () => {
      const { o, till, lahore, karachi } = await twoBranches();
      const kamran = await result("usersCreate", [{ name: "Kamran", role: "admin", pin: "3333", branchId: karachi.id }], o);
      const m = await loginOn(till.deviceToken, kamran.id, "3333");
      expect((await api("warehousesCreate", [{ name: "Godown 1", branchId: karachi.id }], m)).statusCode).toBe(200);
      const lahoreShop = lahore.places[0].id;
      for (const [channel, args] of [
        ["warehousesCreate", [{ name: "Godown 1", branchId: lahore.id }]],
        ["warehousesUpdate", [{ id: lahoreShop, name: "Main shop" }]],
        ["branchesCreate", [{ name: "Islamabad" }]],
        ["branchesUpdate", [{ id: karachi.id, name: "Karachi Saddar" }]],
        ["devicesSetBranch", [{ deviceId: till.device.id, branchId: lahore.id }]],
      ] as const)
        expect((await api(channel, [...args], m)).statusCode, channel).toBe(403);
      expect(await db.select().from(auditLog).where(eq(auditLog.action, "access.denied"))).toHaveLength(5);
    });

    it("items per branch: a till sees its own range and price; a branch manager sets only their own branch", async () => {
      const { o, till, owner, lahore, karachi } = await twoBranches();
      const item = await result("itemsCreate", [{ name: "Dinner plate", salePrice: 500, sku: "PL-1" }], o);
      const kamran = await result("usersCreate", [{ name: "Kamran", role: "admin", pin: "3333", branchId: karachi.id }], o);
      const m = await loginOn(till.deviceToken, kamran.id, "3333");
      const set = (branchId: string, extra: object) => [{ itemId: item.id, branchId, sold: true, ...extra }];
      expect((await api("itemsSetBranch", set(lahore.id, { salePrice: 450 }), m)).statusCode).toBe(403);
      expect((await api("itemsSetAllBranches", [{ itemId: item.id, allBranches: false }], m)).statusCode).toBe(403);
      await result("itemsSetBranch", set(karachi.id, { salePrice: 550 }), m);

      const t = await loginOn(till.deviceToken, owner.user!.id, "4321");
      const here = async () =>
        (await result("itemsList", [undefined, { sellHere: true }], t)).map((i: { name: string; salePrice: number }) => [
          i.name,
          i.salePrice,
        ]);
      expect(await here()).toEqual([["Dinner plate", 55000]]);
      expect((await result("itemsFindByCode", ["PL-1"], t)).item.salePrice).toBe(55000);
      expect((await result("itemsList", [], t))[0].salePrice).toBe(50000);

      await result("itemsSetBranch", set(karachi.id, { sold: false }), m);
      expect(await here()).toEqual([]);
      expect((await result("itemsFindByCode", ["PL-1"], t)).soldHere).toBe(false);
      const logs = await db.select().from(auditLog).where(eq(auditLog.action, "item.branch"));
      expect(logs.map((l) => l.summary).sort()).toEqual([
        "Dinner plate at Karachi: not sold",
        "Dinner plate at Karachi: sold at Rs 550.00",
      ]);
    });

    it("stock transfers: Lahore sends, Karachi's manager receives; staff act only for their own branch", async () => {
      const { o, till, bilal, lahore, karachi } = await twoBranches();
      const item = await result("itemsCreate", [{ name: "Dinner plate", salePrice: 500, openingStock: 10 }], o);
      const kamran = await result("usersCreate", [{ name: "Kamran", role: "admin", pin: "3333", branchId: karachi.id }], o);
      const m = await loginOn(till.deviceToken, kamran.id, "3333");
      const b = await loginOn(o.device, bilal.id, "1111");
      const [lahoreShop, karachiShop] = [lahore.places[0], karachi.places[0]];
      const send = [
        { fromWarehouseId: lahoreShop.id, toWarehouseId: karachiShop.id, date: Date.now(), lines: [{ itemId: item.id, qty: 4 }] },
      ];
      // Karachi's manager can't send Lahore's stock; a cashier can't move stock at all.
      expect((await api("transfersCreate", send, m)).statusCode).toBe(403);
      expect((await api("transfersCreate", send, b)).statusCode).toBe(403);
      const sent = await result("transfersCreate", send, o);
      expect(sent).toMatchObject({ status: "in_transit", fromBranchId: lahore.id, toBranchId: karachi.id });

      // It shows under Karachi's bell, not Lahore's.
      expect((await result("alertsList", [], m)).transfers).toEqual({ count: 1 });
      expect((await result("alertsList", [], o)).transfers).toBeUndefined();

      const receive = [{ id: sent.id, date: Date.now(), lines: [{ itemId: item.id, received: 3, broken: 1 }] }];
      const received = await result("transfersReceive", receive, m);
      expect(received.status).toBe("received");
      expect(received.lines[0]).toMatchObject({ sent: 4, received: 3, broken: 1, onTheWay: 0 });
      expect((await result("transfersList", [{ view: "incoming", branchId: karachi.id }], b)).rows).toHaveLength(1);

      const logs = await db.select().from(auditLog).where(like(auditLog.action, "stock.transfer%"));
      const route = `Lahore · ${lahoreShop.name} → Karachi · ${karachiShop.name} (1 item)`;
      expect(logs.map((l) => l.summary).sort()).toEqual([`Received ${sent.number}: ${route}`, `Sent ${sent.number}: ${route}`]);
    });

    it("in a browser any staff member logs in and works at their own branch; tills still keep to theirs", async () => {
      const { o, owner, till, karachi } = await twoBranches();
      const tariq = await result("usersCreate", [{ name: "Tariq", role: "cashier", pin: "3333", branchId: karachi.id }], o);

      // The owner's browser (signed in, not paired): Tariq of Karachi logs in there, at Karachi.
      const inBrowser = await loginOn(owner.deviceToken, tariq.id, "3333");
      const status = await result("onboardingGetStatus", [], inBrowser);
      expect([status.branch.name, status.cashAccountId]).toEqual(["Karachi", karachi.cashAccountId]);
      // Logged out, the browser is back at the shop's first branch (where the owner works by default).
      await result("authLogout", [], inBrowser);
      expect((await result("onboardingGetStatus", [], { device: owner.deviceToken })).branch.name).toBe("Lahore");

      // A paired till is still at one shop: Tariq works at its branch, Bilal (Lahore) doesn't.
      await loginOn(till.deviceToken, tariq.id, "3333");
      const lahoreTill = await pairTill(o, "Lahore counter");
      const refused = await api("usersVerifyPin", [{ userId: tariq.id, pin: "3333" }], { device: lahoreTill.deviceToken });
      expect([refused.statusCode, refused.json().error]).toEqual([400, "Tariq works at Karachi. This till is at Lahore."]);
    });

    it("Connect to your shop: the owner's login on a new computer, then the branch it's at, joins it there", async () => {
      const { o, karachi } = await twoBranches();
      const wrong = await post("/auth/connect", { login: "03001234567", password: "nope-nope" });
      expect([wrong.statusCode, wrong.json().error]).toEqual([401, "That login and password don't match."]);

      // Two branches: the computer asks which one, and nothing is handed out yet.
      const asked = await post("/auth/connect", { login: "03001234567", password: "secret-pass" });
      expect(asked.json()).toEqual({
        branches: [expect.objectContaining({ name: "Lahore" }), { id: karachi.id, name: "Karachi" }],
      });
      expect(await db.select().from(pairingCodes).where(eq(pairingCodes.branchId, karachi.id))).toHaveLength(0);

      const { code } = (
        await post("/auth/connect", { login: "03001234567", password: "secret-pass", branchId: karachi.id })
      ).json();
      const paired = await post("/auth/pair", { code, deviceName: "Karachi counter 2" });
      expect(paired.statusCode, paired.body).toBe(200);
      expect(paired.json().context.branch.name).toBe("Karachi");
      expect(
        await db.select().from(auditLog).where(eq(auditLog.summary, "Signed in on a new computer to add a till at Karachi")),
      ).toHaveLength(1);

      // A closed branch can't take a new till.
      const multan = await result("branchesCreate", [{ name: "Multan" }], o);
      await result("branchesClose", [{ id: multan.id, closed: true }], o);
      const closed = await post("/auth/connect", { login: "03001234567", password: "secret-pass", branchId: multan.id });
      expect([closed.statusCode, closed.json().error]).toEqual([400, "Multan is closed. Reopen it first."]);
    });

    it("Stop being online, then put online again: the same till comes back with a new token; another shop's login can't", async () => {
      const { till } = await twoBranches();
      const deviceId = till.device.id;
      // Stopped: the till signs itself out, and its token no longer works.
      expect((await post("/auth/sign-out", {}, auth({ device: till.deviceToken }))).statusCode).toBe(200);
      expect((await api("onboardingGetStatus", [], { device: till.deviceToken })).statusCode).toBe(401);

      await signUp("0300-7654321", "Another Shop");
      const other = await post("/auth/reconnect", { login: "03007654321", password: "secret-pass", deviceId });
      expect([other.statusCode, other.json().error]).toEqual([400, "That login is for a different shop."]);
      const wrong = await post("/auth/reconnect", { login: "03001234567", password: "nope-nope", deviceId });
      expect(wrong.statusCode).toBe(401);

      const back = await post("/auth/reconnect", { login: "03001234567", password: "secret-pass", deviceId });
      expect(back.statusCode, back.body).toBe(200);
      const status = await result("onboardingGetStatus", [], { device: back.json().deviceToken });
      expect([status.deviceId, status.branch.name]).toEqual([deviceId, "Karachi"]);
      expect(await db.select().from(auditLog).where(eq(auditLog.summary, "Karachi counter (B) is online again"))).toHaveLength(1);
    });

    it("Connect to your shop: a shop with one branch connects straight away", async () => {
      await signUp("0300-7654321", "One Branch Crockery");
      const answer = (await post("/auth/connect", { login: "03007654321", password: "secret-pass" })).json();
      expect(answer.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect((await post("/auth/pair", { code: answer.code, deviceName: "Counter 2" })).statusCode).toBe(200);
    });

    it("Scan with your phone: the owner's phone approves the computer's QR code for a branch; only that computer collects it", async () => {
      const { o, bilal, karachi } = await twoBranches();
      const started = (await post("/auth/links", {})).json();
      expect(started.url).toBe(`http://localhost:5180/#/connect/${started.id}`);
      const check = (secret: string) => post("/auth/links/check", { id: started.id, secret });
      const invalid = [400, "That QR code isn't valid any more. Show a new one on the computer."];

      // Anyone who sees the QR code knows the id, but not the secret.
      expect([(await check("guess")).statusCode, (await check("guess")).json().error]).toEqual(invalid);
      expect((await check(started.secret)).json()).toEqual({ waiting: true });

      // Approving needs a manager and their PIN typed again, and a branch.
      const approve = (body: Record<string, unknown>, who = o) =>
        post("/auth/links/approve", { id: started.id, deviceName: "Karachi counter 3", ...body }, auth(who));
      const cashier = await loginOn(o.device, bilal.id, "1111");
      expect((await approve({ branchId: karachi.id, pin: "1111" }, cashier)).statusCode).toBe(403);
      expect((await approve({ branchId: karachi.id, pin: "9999" })).json().error).toBe("That PIN isn't right.");
      expect((await approve({ pin: "4321" })).json().error).toBe("Choose the branch.");
      expect((await check(started.secret)).json()).toEqual({ waiting: true });
      expect((await approve({ branchId: karachi.id, pin: "4321" })).statusCode).toBe(200);
      expect([(await approve({ branchId: karachi.id, pin: "4321" })).statusCode]).toEqual([400]);

      // The computer's next check gets a one-time code and joins Karachi with the name the owner gave.
      const approved = (await check(started.secret)).json();
      expect(approved.deviceName).toBe("Karachi counter 3");
      const paired = await post("/auth/pair", { code: approved.code, deviceName: approved.deviceName });
      expect(paired.json().context.branch.name).toBe("Karachi");
      expect(
        await db
          .select()
          .from(auditLog)
          .where(eq(auditLog.summary, "Approved a new computer from a phone to add a till at Karachi")),
      ).toHaveLength(1);
      // Spent: it can't be collected twice.
      expect((await check(started.secret)).statusCode).toBe(400);

      // After 10 minutes the QR code can't be approved, and the computer is told to show a new one.
      const late = (await post("/auth/links", {})).json();
      await db
        .update(linkRequests)
        .set({ expiresAt: Date.now() - 1 })
        .where(eq(linkRequests.id, late.id));
      const lateApprove = await post("/auth/links/approve", { id: late.id, branchId: karachi.id, pin: "4321" }, auth(o));
      expect([lateApprove.statusCode, lateApprove.json().error]).toEqual(invalid);
      expect((await post("/auth/links/check", { id: late.id, secret: late.secret })).json()).toEqual({ expired: true });
    });

    it("a pairing code adds the new till straight to its branch; a closed branch gets no codes", async () => {
      const { o, karachi } = await twoBranches();
      // The owner's PIN confirms it, from a till or the browser: none or a wrong one gets no code.
      for (const pin of [undefined, "9999", "12"]) {
        const refused = await post("/auth/pairing-codes", { branchId: karachi.id, pin }, auth(o));
        expect([refused.statusCode, refused.json().error]).toEqual([400, "That PIN isn't right."]);
      }
      expect(await db.select().from(pairingCodes).where(eq(pairingCodes.branchId, karachi.id))).toHaveLength(0);
      const { code } = (await post("/auth/pairing-codes", { branchId: karachi.id, pin: "4321" }, auth(o))).json();
      const paired = await post("/auth/pair", { code, deviceName: "Karachi counter 2" });
      expect(paired.statusCode, paired.body).toBe(200);
      expect(paired.json().context.branch.name).toBe("Karachi");
      expect(
        await db.select().from(auditLog).where(eq(auditLog.summary, "Created a code to add a till at Karachi")),
      ).toHaveLength(1);

      const multan = await result("branchesCreate", [{ name: "Multan" }], o);
      await result("branchesClose", [{ id: multan.id, closed: true }], o);
      const closed = await post("/auth/pairing-codes", { branchId: multan.id, pin: "4321" }, auth(o));
      expect([closed.statusCode, closed.json().error]).toEqual([400, "Multan is closed. Reopen it first."]);
    });

    it("branch views: a branch manager only ever sees their own branch, whatever branch they ask for", async () => {
      const { o, till, lahore, karachi } = await twoBranches();
      const item = await result("itemsCreate", [{ name: "Dinner plate", salePrice: 500, openingStock: 10 }], o);
      const sale = await result(
        "salesCreate",
        [
          {
            partyId: null,
            date: Date.now(),
            channel: "pos",
            items: [{ itemId: item.id, qty: 2, unitPrice: 500 }],
            payments: [{ accountId: lahore.cashAccountId, amount: 1000 }],
          },
        ],
        o,
      );
      expect(sale.branchId).toBe(lahore.id);
      const kamran = await result("usersCreate", [{ name: "Kamran", role: "admin", pin: "3333", branchId: karachi.id }], o);
      const m = await loginOn(till.deviceToken, kamran.id, "3333");
      const day = { start: Date.now() - 86_400_000, end: Date.now() + 86_400_000 };
      const sales = async (who: typeof o, branchId?: string) =>
        (await result("salesList", [day.start, day.end, { branchId }], who)).rows.map((r: { id: string }) => r.id);

      // The owner picks any branch, or all of them.
      expect(await sales(o)).toEqual([sale.id]);
      expect(await sales(o, lahore.id)).toEqual([sale.id]);
      expect(await sales(o, karachi.id)).toEqual([]);
      // Karachi's manager asking for Lahore (or for everything) still gets Karachi.
      expect(await sales(m, lahore.id)).toEqual([]);
      expect(await sales(m)).toEqual([]);
      const home = (who: typeof o, branchId?: string) =>
        result("dashboardOverview", [{ current: day, previous: day, bars: [day], asOf: Date.now(), branchId }], who);
      expect((await home(o, lahore.id)).sales[0]).toBe(100_000);
      expect((await home(m, lahore.id)).sales[0]).toBe(0);
      const plates = async (who: typeof o, branchId?: string) =>
        (await result("itemsList", [undefined, { branchView: true, branchId }], who))[0].currentStock;
      expect(await plates(o, lahore.id)).toBe(8);
      expect(await plates(m, lahore.id)).toBe(0);
      expect(await plates(o)).toBe(8);

      // And can't void Lahore's sale from Karachi's till.
      const refused = await api("salesVoid", [sale.id, { reason: "mistake" }], m);
      expect([refused.statusCode, refused.json().error]).toEqual([
        400,
        "This bill was made at Lahore. Delete or change it at a Lahore till, or take a return here.",
      ]);
      expect((await result("salesVoid", [sale.id, { reason: "mistake" }], o)).voidedAt).toBeTruthy();
    });

    it("moving a till logs its branch staff out; staff edits keep the business safe", async () => {
      const { o, owner, till, bilal, lahore, karachi } = await twoBranches();
      // Bilal moves to Karachi and works on its till, until the till is moved to Lahore... and back.
      const edit = (extra: object) => [
        { id: bilal.id, name: "Bilal", role: "cashier", branchId: karachi.id, active: true, ...extra },
      ];
      await result("usersUpdate", edit({}), o);
      const b = await loginOn(till.deviceToken, bilal.id, "1111");
      expect((await api("itemsList", [], b)).statusCode).toBe(200);
      await result("devicesSetBranch", [{ deviceId: till.device.id, branchId: lahore.id }], o);
      expect((await api("itemsList", [], b)).json().code).toBe(AUTH_ERROR_CODES.loginNeeded);

      // Owners can't lock themselves out or leave the business without an owner.
      const self = (extra: object) => [
        { id: owner.user!.id, name: "Aslam", role: "owner", branchId: null, active: true, ...extra },
      ];
      expect((await api("usersUpdate", self({ role: "admin" }), o)).json().error).toBe("You can't change your own role.");
      expect((await api("usersUpdate", self({ active: false }), o)).json().error).toBe("You can't switch off your own login.");
      expect((await api("usersUpdate", self({ branchId: lahore.id }), o)).json().error).toBe(
        "An owner works across all branches.",
      );

      // Switching Bilal off ends his sessions and his PIN stops working; it's logged with before and after.
      await result("devicesSetBranch", [{ deviceId: till.device.id, branchId: karachi.id }], o);
      const again = await loginOn(till.deviceToken, bilal.id, "1111");
      await result("usersUpdate", edit({ active: false }), o);
      expect((await api("itemsList", [], again)).json().code).toBe(AUTH_ERROR_CODES.loginNeeded);
      expect(await result("usersVerifyPin", [{ userId: bilal.id, pin: "1111" }], { device: till.deviceToken })).toBeNull();
      const [log] = await db.select().from(auditLog).where(eq(auditLog.summary, "Changed staff Bilal (switched off)"));
      expect(JSON.parse(log!.details!)).toMatchObject({
        before: { active: true },
        after: { active: false, branchId: karachi.id },
      });
    });
  });

  describe("errors", () => {
    it("answers with the message a shopkeeper should see, and keeps desktop-only calls on the desktop", async () => {
      const owner = await signUp();
      const o = { device: owner.deviceToken, session: owner.sessionToken };
      expect((await post("/api/no:such-call", { args: [] }, auth(o))).statusCode).toBe(400);
      const invalid = await api("partiesCreate", [{ name: "", type: "customer", openingBalance: 0 }], o);
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().error).toContain("Name is required");
      const desktopOnly = await api("settingsBackupNow", [], o);
      expect([desktopOnly.statusCode, desktopOnly.json().error]).toEqual([400, "This isn't available in the browser."]);
    });
  });
});
