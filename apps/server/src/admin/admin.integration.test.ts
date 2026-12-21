import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "@business-suite/core/test-utils";
import { askPinHelp, newPinHelpKeys } from "@business-suite/core";
import { auditLog } from "@business-suite/db/schema-mysql";
import { adminActivity, admins, shopAccounts, shopPayments, syncCleanups } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { AUTH_ERROR_CODES } from "@business-suite/api";
import { ADMIN_HEADER, ADMIN_ONLY, ADMIN_SIGNED_OUT, type AdminCall, type AdminCalls } from "@business-suite/api/admin";
import { buildServer } from "../app";
import { PASSWORD_ATTEMPTS_BEFORE_LOCK } from "../lockout";
import { shop, testClient } from "../test-client";
import { ADMIN_SESSION_IDLE_MS, ADMIN_SESSION_MAX_MS } from "./auth";
import { isOlder } from "./shops";
import { totpCode, totpStep } from "./totp";

const SETUP_CODE = "a-long-setup-code-for-tests";
const PASSWORD = "a long password 123";
const pinKeys = newPinHelpKeys();
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

describe("Admin panel (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;

  beforeEach(async () => {
    // Only the clock is faked: 10:00 on 20 Dec 2026 in Pakistan. Timers and the database run as usual.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T05:00:00Z") });
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({
      db,
      authRateLimit: 1000,
      webUrl: "https://app.example.pk",
      admin: {
        secret: Buffer.alloc(32, 7),
        setupCode: SETUP_CODE,
        panelUrl: "https://app.example.pk/admin",
        pinHelpKey: pinKeys.privateKey,
        signInRateLimit: 1000,
      },
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });
  const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

  const { post, auth, api, result, signUp, pairTill } = testClient(() => app);

  /** One call from the panel; `cookie` is the session's. */
  const raw = (call: string, input: unknown, cookie?: string, headers: Record<string, string> = { [ADMIN_HEADER]: "1" }) =>
    post(`/admin-api/${call}`, input, { ...headers, ...(cookie && { cookie }) });
  const cookieFrom = (res: Awaited<ReturnType<typeof raw>>) => String(res.headers["set-cookie"]).split(";")[0]!;

  async function enrol(proof: { setupCode: string } | { link: string }, name = "Faizan", email = "faizan@example.pk") {
    const start = (await raw("enrolStart", proof)).json().result as AdminCalls["enrolStart"]["output"];
    const code = totpCode(start.secret, totpStep(Date.now()));
    const res = await raw("enrolFinish", { ...proof, name, email, password: PASSWORD, code, ticket: start.ticket });
    expect(res.statusCode, res.body).toBe(200);
    const done = res.json().result as AdminCalls["enrolFinish"]["output"];
    return { cookie: cookieFrom(res), secret: start.secret, email, ...done };
  }

  /** The first admin, and typed calls as them (or as someone else). */
  async function panel(cookie?: string) {
    const session = cookie ?? (await enrol({ setupCode: SETUP_CODE })).cookie;
    const call = async <C extends AdminCall>(name: C, input: AdminCalls[C]["input"]): Promise<AdminCalls[C]["output"]> => {
      const res = await raw(name, input, session);
      expect(res.statusCode, res.body).toBe(200);
      return res.json().result;
    };
    const refused = async <C extends AdminCall>(name: C, input: AdminCalls[C]["input"]) => {
      const res = await raw(name, input, session);
      expect(res.statusCode, res.body).toBeGreaterThanOrEqual(400);
      return { status: res.statusCode, error: res.json().error as string };
    };
    return { call, refused, cookie: session };
  }
  type Panel = Awaited<ReturnType<typeof panel>>;

  const tokens = (c: { deviceToken: string; sessionToken?: string }) => ({ device: c.deviceToken, session: c.sessionToken });
  const standing = async (device: string) => (await post("/auth/standing", {}, auth({ device }))).json();
  const pay = async (p: Panel, shopId: string, months = 1, more: Partial<AdminCalls["paymentAdd"]["input"]> = {}) => {
    const { lastDay } = await p.call("shopGet", { shopId });
    return p.call("paymentAdd", {
      id: crypto.randomUUID(),
      shopId,
      seenLastDay: lastDay,
      amount: 3000,
      method: "jazzcash",
      months,
      ...more,
    });
  };
  const autoStop = (p: Panel, more: Partial<AdminCalls["settingsSave"]["input"]> = {}) =>
    p.call("settingsSave", {
      trialDays: 14,
      warningDays: 7,
      autoStop: true,
      monthlyPrice: 3000,
      howToPay: "JazzCash 0300-1234567",
      whatsApp: "0300 1234567",
      ...more,
    });

  describe("signing in", () => {
    it("makes the first admin with the setup code, once", async () => {
      expect((await raw("session", {})).json().result).toEqual({ state: "setup" });
      expect((await raw("enrolStart", { setupCode: "wrong" })).statusCode).toBe(400);
      const me = await enrol({ setupCode: SETUP_CODE });
      expect(me.user).toMatchObject({ name: "Faizan", role: "admin" });
      expect(me.backupCodes).toHaveLength(8);
      expect((await raw("session", {}, me.cookie)).json().result).toEqual({ state: "signedIn", user: me.user });
      expect((await raw("session", {})).json().result).toEqual({ state: "signedOut" });
      expect((await raw("enrolStart", { setupCode: SETUP_CODE })).statusCode).toBe(409);
    });

    it("keeps the cookie from scripts and other sites, and stores no secret readable", async () => {
      const start = (await raw("enrolStart", { setupCode: SETUP_CODE })).json().result;
      const res = await raw("enrolFinish", {
        setupCode: SETUP_CODE,
        name: "F",
        email: "F@Example.pk",
        password: PASSWORD,
        code: totpCode(start.secret, totpStep(Date.now())),
        ticket: start.ticket,
      });
      expect(String(res.headers["set-cookie"])).toMatch(/HttpOnly; SameSite=Strict/);
      const [saved] = await db.select().from(admins);
      expect(saved!.email).toBe("f@example.pk");
      expect(JSON.stringify(saved)).not.toContain(start.secret);
      expect(JSON.stringify(saved)).not.toContain(PASSWORD);
    });

    it("needs the right password and a fresh phone code; each code works once", async () => {
      const me = await enrol({ setupCode: SETUP_CODE });
      const now = () => totpCode(me.secret, totpStep(Date.now()));
      const signIn = (password: string, code: string, email = me.email) => raw("signIn", { email, password, code });
      expect((await signIn(PASSWORD, now())).statusCode).toBe(401); // the code used to set up
      pass(60_000);
      const wrong = [
        await signIn("not the password", now()),
        await signIn(PASSWORD, "000000"),
        await signIn(PASSWORD, now(), "x@example.pk"),
      ];
      expect(new Set(wrong.map((r) => `${r.statusCode} ${r.json().error}`)).size).toBe(1);
      const ok = await signIn(PASSWORD, now(), "FAIZAN@example.pk");
      expect(ok.statusCode, ok.body).toBe(200);
      expect((await signIn(PASSWORD, now())).statusCode).toBe(401);
    });

    it("takes a backup code once, when the phone is lost", async () => {
      const me = await enrol({ setupCode: SETUP_CODE });
      const signIn = (code: string) => raw("signIn", { email: me.email, password: PASSWORD, code });
      expect((await signIn(me.backupCodes[0]!.toLowerCase())).statusCode).toBe(200);
      expect((await signIn(me.backupCodes[0]!)).statusCode).toBe(401);
      expect((await signIn(me.backupCodes[1]!)).statusCode).toBe(200);
    });

    it("locks after repeated wrong tries, even for the right ones, then opens again", async () => {
      const me = await enrol({ setupCode: SETUP_CODE });
      pass(60_000);
      const signIn = (password: string) =>
        raw("signIn", { email: me.email, password, code: totpCode(me.secret, totpStep(Date.now())) });
      for (let i = 1; i < PASSWORD_ATTEMPTS_BEFORE_LOCK; i++) expect((await signIn("wrong")).statusCode).toBe(401);
      expect((await signIn("wrong")).statusCode).toBe(423);
      expect((await signIn(PASSWORD)).statusCode).toBe(423);
      pass(31_000);
      expect((await signIn(PASSWORD)).statusCode).toBe(200);
    });

    it("ends a session that is idle, old or signed out", async () => {
      const me = await enrol({ setupCode: SETUP_CODE });
      const home = async (cookie: string) => {
        const res = await raw("home", {}, cookie);
        return res.statusCode === 200 ? "in" : res.json().code;
      };
      for (let t = 0; t + HOUR < ADMIN_SESSION_MAX_MS; t += HOUR) {
        expect(await home(me.cookie)).toBe("in");
        pass(HOUR);
      }
      pass(HOUR);
      expect(await home(me.cookie)).toBe(ADMIN_SIGNED_OUT);

      const signIn = async () =>
        cookieFrom(await raw("signIn", { email: me.email, password: PASSWORD, code: totpCode(me.secret, totpStep(Date.now())) }));
      const idle = await signIn();
      pass(ADMIN_SESSION_IDLE_MS);
      expect(await home(idle)).toBe(ADMIN_SIGNED_OUT);
      const left = await signIn();
      await raw("signOut", {}, left);
      expect(await home(left)).toBe(ADMIN_SIGNED_OUT);
    });

    it("refuses calls without the panel's header, made-up calls, and a shop's login", async () => {
      const { cookie } = await panel();
      expect((await raw("home", {}, cookie, {})).statusCode).toBe(403);
      expect((await raw("constructor", {}, cookie)).statusCode).toBe(400);
      const owner = await signUp();
      const res = await raw("home", {}, undefined, { [ADMIN_HEADER]: "1", ...auth(tokens(owner)) } as Record<string, string>);
      expect([res.statusCode, res.json().code]).toEqual([401, ADMIN_SIGNED_OUT]);
      expect((await post("/api/users:list", { args: [] }, { cookie })).statusCode).toBe(401);
    });

    it("isn't there at all without its secret key, nor at another host name", async () => {
      const without = await buildServer({ db });
      const there = await buildServer({
        db,
        admin: { secret: Buffer.alloc(32), panelUrl: "https://admin.example.pk/admin", host: "admin.example.pk" },
      });
      const session = (server: FastifyInstance, host: string) =>
        server.inject({ method: "POST", url: "/admin-api/session", payload: {}, headers: { host, [ADMIN_HEADER]: "1" } });
      expect((await session(without, "app.example.pk")).statusCode).toBe(404);
      expect((await session(there, "app.example.pk")).statusCode).toBe(404);
      expect((await session(there, "admin.example.pk")).statusCode).toBe(200);
      await Promise.all([without.close(), there.close()]);
    });
  });

  describe("shops", () => {
    it("shows a new shop by itself, on a 14-day trial that counts today", async () => {
      const p = await panel();
      await signUp("0300-1111111", "Ali Crockery");
      const { rows, counts, total } = await p.call("shopsList", { page: 1 });
      expect(rows).toMatchObject([
        { name: "Ali Crockery", ownerName: "Aslam", login: "923001111111", status: "trial", lastDay: "2027-01-02", daysLeft: 13 },
      ]);
      expect([total, counts]).toEqual([1, { trial: 1, active: 0, late: 0, stopped: 0 }]);
    });

    it("starts the trial of a shop that worked offline when it goes online", async () => {
      // The rows such a till sends: those of a shop here, under ids of their own.
      await signUp();
      const ids = new Map<string, string>();
      const rows = [];
      for (const table of ["businesses", "branches", "devices", "users"]) {
        const [found] = (await db.execute(sql.raw(`SELECT * FROM ${table}`))) as unknown as [Record<string, unknown>[]];
        for (const data of found) rows.push({ table, data });
      }
      const body = JSON.stringify(rows).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
        if (!ids.has(id)) ids.set(id, crypto.randomUUID());
        return ids.get(id)!;
      });
      const res = await post("/auth/go-online", { login: "0333-4567890", password: "secret-pass", rows: JSON.parse(body) });
      expect(res.statusCode, res.body).toBe(200);
      expect(await standing(res.json().deviceToken)).toMatchObject({ status: "trial", lastDay: "2027-01-02", daysLeft: 13 });
    });

    it("leaves shops from before the panel active, with no end day", async () => {
      const before = await buildServer({ db });
      const res = await before.inject({
        method: "POST",
        url: "/auth/sign-up",
        payload: { login: "0300-2222222", password: "secret-pass", onboarding: shop("Old Shop") },
      });
      await before.close();
      expect(await db.select().from(shopAccounts)).toEqual([]);
      const p = await panel();
      await autoStop(p);
      pass(400 * DAY);
      const again = await panel((await enrolAgain()).cookie);
      const { rows } = await again.call("shopsList", { status: "active", page: 1 });
      expect(rows).toMatchObject([{ name: "Old Shop", status: "active", lastDay: null, daysLeft: null }]);
      expect((await api("usersList", [], { device: res.json().deviceToken })).statusCode).toBe(200);
    });
    /** Signed in again after the clock moved far ahead. */
    async function enrolAgain() {
      const [admin] = await db.select().from(admins);
      const { createLink } = await import("../one-time-links");
      const { token } = await createLink(db, "teamInvite", { adminId: admin!.id });
      return enrol({ link: token });
    }

    it("finds a shop by name, owner, email or phone as people type it, and treats % as a letter", async () => {
      const p = await panel();
      await signUp("0300-1111111", "Ali Crockery");
      await signUp("sana@mart.pk", "City 100% Mart");
      const found = async (search: string) => (await p.call("shopsList", { search, page: 1 })).rows.map((r) => r.name);
      expect(await found("crock")).toEqual(["Ali Crockery"]);
      expect(await found("0300 111")).toEqual(["Ali Crockery"]);
      expect(await found("+92 300 1111111")).toEqual(["Ali Crockery"]);
      expect(await found("SANA@")).toEqual(["City 100% Mart"]);
      expect(await found("aslam")).toHaveLength(2);
      expect(await found("%")).toEqual(["City 100% Mart"]);
      expect(await found("nobody")).toEqual([]);
    });

    it("pages the list", async () => {
      const p = await panel();
      for (let i = 0; i < 26; i++) {
        const id = crypto.randomUUID();
        await db.execute(
          sql`INSERT INTO businesses (id, name, business_type, created_at, updated_at) VALUES (${id}, ${`Shop ${i}`}, 'pharmacy', ${i}, 0)`,
        );
      }
      const [one, two] = [await p.call("shopsList", { page: 1 }), await p.call("shopsList", { page: 2 })];
      expect([one.rows.length, two.rows.length, one.total]).toEqual([25, 1, 26]);
      expect(two.rows[0]!.name).toBe("Shop 0");
    });

    it("shows a shop's computers, branch and version, and nothing of its business", async () => {
      const p = await panel();
      const owner = await signUp();
      const till = await pairTill(tokens(owner));
      await result("partiesCreate", [{ name: "Secret Customer", type: "customer", openingBalance: 500 }], tokens(owner));
      await post("/sync/status", {}, { ...auth({ device: till.deviceToken }), "x-app-version": "0.8.0" });
      await post("/sync/status", {}, { ...auth({ device: till.deviceToken }), "x-app-version": "<script>" });
      const detail = await p.call("shopGet", { shopId: owner.context.business.id });
      expect(detail.computers).toMatchObject([
        { code: "A", browser: true, removed: false },
        { code: "B", name: "Counter 2", browser: false, appVersion: "0.8.0", lastOnlineAt: Date.now() },
      ]);
      expect(detail.branches).toBe(1);
      expect(Object.keys(detail).sort()).toEqual(
        [
          "activity",
          "branches",
          "computers",
          "createdAt",
          "daysLeft",
          "hasPaid",
          "id",
          "lastDay",
          "lastOnlineAt",
          "login",
          "monthlyPrice",
          "name",
          "notes",
          "ownPrice",
          "ownerName",
          "payments",
          "status",
          "stopReason",
          "stoppedByHand",
          "worksUntil",
        ].sort(),
      );
      expect(JSON.stringify(detail)).not.toContain("Secret Customer");
    });

    it("removes a computer: it is signed out, and both activity logs say so", async () => {
      const p = await panel();
      const owner = await signUp();
      const till = await pairTill(tokens(owner));
      await p.call("computerRemove", { deviceId: till.device.id });
      const res = await post("/sync/status", {}, auth({ device: till.deviceToken }));
      expect([res.statusCode, res.json().code]).toEqual([401, AUTH_ERROR_CODES.deviceSignedOut]);
      expect((await post("/auth/standing", {}, auth({ device: owner.deviceToken }))).statusCode).toBe(200);
      const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "device.revoke"));
      expect(entry).toMatchObject({ businessId: owner.context.business.id, summary: "Support removed Counter 2 (B)" });
    });

    it("lists tills that run an old app", async () => {
      const p = await panel();
      const owner = await signUp();
      const [a, b] = [await pairTill(tokens(owner), "Old till"), await pairTill(tokens(owner), "New till")];
      expect((await p.call("computersList", { page: 1, oldOnly: true })).rows).toEqual([]);
      const says = (till: typeof a, version: string) =>
        post("/sync/status", {}, { ...auth({ device: till.deviceToken }), "x-app-version": version });
      await says(a, "0.9.9");
      await says(b, "0.10.0");
      expect(await p.call("computersList", { page: 1 })).toMatchObject({ total: 2, newest: "0.10.0" });
      expect((await p.call("computersList", { page: 1, oldOnly: true })).rows).toMatchObject([
        { name: "Old till", oldVersion: true },
      ]);
      expect((await p.call("computersList", { page: 1, search: "new" })).rows).toMatchObject([
        { name: "New till", oldVersion: false },
      ]);
      expect([isOlder("0.9.9", "0.10.0"), isOlder("1.0.0", "1.0.0"), isOlder("1.0.1", "1.0.0")]).toEqual([true, false, false]);
    });

    it("shows a computer whose sync is stuck, and why", async () => {
      const p = await panel();
      const owner = await signUp();
      const till = await pairTill(tokens(owner));
      await post(
        "/sync/push",
        {
          deviceTime: Date.now(),
          entries: [
            { seq: 1, table: "sync_state", rowId: crypto.randomUUID(), op: "insert", changed: null, data: {}, at: 1, seen: 0 },
          ],
        },
        auth({ device: till.deviceToken }),
      );
      const stuck = { name: "Counter 2", syncProblem: '"sync_state" isn\'t a synced table.', syncProblemAt: expect.any(Number) };
      expect((await p.call("computersList", { page: 1 })).rows).toMatchObject([stuck]);
      const { computers } = await p.call("shopGet", { shopId: owner.context.business.id });
      expect(computers).toMatchObject([{ browser: true, syncProblem: null, syncProblemAt: null }, stuck]);
    });

    it("puts late shops, ending trials and quiet shops on Home", async () => {
      const p = await panel();
      const late = await signUp("0300-1111111", "Late Shop");
      const ending = await signUp("0300-2222222", "Ending Trial");
      const quiet = await signUp("0300-3333333", "Quiet Shop");
      await signUp("0300-4444444", "Fine Shop");
      const setTrial = (c: typeof late, day: string) =>
        db.update(shopAccounts).set({ trialEndsOn: day }).where(eq(shopAccounts.businessId, c.context.business.id));
      await setTrial(late, "2026-12-18");
      await setTrial(ending, "2026-12-22");
      await db.execute(
        sql`UPDATE device_tokens SET last_used_at = ${Date.now() - 8 * DAY} WHERE business_id = ${quiet.context.business.id}`,
      );
      const home = await p.call("home", {});
      expect(home.attention.map((s) => [s.name, s.why, s.daysLeft])).toEqual([
        ["Late Shop", "late", -2],
        ["Ending Trial", "trialEnding", 2],
        ["Quiet Shop", "quiet", 13],
      ]);
      expect([home.counts.late, home.counts.trial, home.joinedThisMonth, home.newest.length]).toEqual([1, 3, 4, 4]);
    });
  });

  describe("trial, payments and stopping", () => {
    it("trial → late → stopped by itself → open again after a payment; nothing is signed out", async () => {
      const p = await panel();
      await autoStop(p);
      const owner = await signUp();
      const till = await pairTill(tokens(owner));
      const shopId = owner.context.business.id;
      const works = async () =>
        [
          (await api("usersList", [], { device: owner.deviceToken })).statusCode,
          (await post("/sync/status", {}, auth({ device: till.deviceToken }))).statusCode,
        ].join();

      vi.setSystemTime(Date.parse("2027-01-02T18:59:00Z")); // the last minute of the last day
      expect([(await standing(till.deviceToken)).status, await works()]).toEqual(["trial", "200,200"]);
      pass(2 * 60_000);
      expect(await standing(till.deviceToken)).toEqual({
        shopName: "Al-Karam Medical Store",
        status: "late",
        lastDay: "2027-01-02",
        daysLeft: -1,
        worksUntil: "2027-01-09",
        monthlyPrice: 300_000,
        howToPay: "JazzCash 0300-1234567",
        whatsApp: "923001234567",
      });
      vi.setSystemTime(Date.parse("2027-01-09T18:00:00Z"));
      expect(await works()).toBe("200,200");
      vi.setSystemTime(Date.parse("2027-01-09T19:00:00Z"));
      expect(await works()).toBe("403,403");
      const refused = await post("/sync/push", {}, auth({ device: till.deviceToken }));
      expect(refused.json()).toMatchObject({
        code: AUTH_ERROR_CODES.shopStopped,
        error: expect.stringContaining("Nothing is lost"),
      });
      expect((await standing(till.deviceToken)).status).toBe("stopped");

      const again = await panel((await signInAgain()).cookie);
      expect(await pay(again, shopId)).toEqual({ paidUntil: "2027-02-09" }); // 10 Jan for a month: the warning days are over
      expect([(await standing(till.deviceToken)).status, await works()]).toEqual(["active", "200,200"]);
    });
    /** The same admin after their session ended, with a new link. */
    async function signInAgain() {
      const [admin] = await db.select().from(admins);
      const { createLink } = await import("../one-time-links");
      return enrol({ link: (await createLink(db, "teamInvite", { adminId: admin!.id })).token });
    }

    it("never stops a late shop while 'stop by itself' is off, as at first", async () => {
      const owner = await signUp();
      pass(100 * DAY);
      expect(await standing(owner.deviceToken)).toMatchObject({ status: "late", worksUntil: null });
      expect((await api("usersList", [], { device: owner.deviceToken })).statusCode).toBe(200);
    });

    it("paying early adds to the end; a few days late carries on from the last day", async () => {
      const p = await panel();
      const shopId = (await signUp()).context.business.id;
      expect(await p.call("paymentPreview", { shopId, months: 1 })).toEqual({ from: "2027-01-03", to: "2027-02-02" });
      expect(await pay(p, shopId)).toEqual({ paidUntil: "2027-02-02" });
      expect(await pay(p, shopId, 12)).toEqual({ paidUntil: "2028-02-02" });
      await db.update(shopAccounts).set({ paidUntil: "2026-12-15" });
      expect(await pay(p, shopId)).toEqual({ paidUntil: "2027-01-15" });
    });

    it("counts a payment sent twice once, and refuses one made on old information", async () => {
      const p = await panel();
      const shopId = (await signUp()).context.business.id;
      const payment = {
        id: crypto.randomUUID(),
        shopId,
        seenLastDay: "2027-01-02",
        amount: 2999.5,
        method: "cash" as const,
        months: 1,
      };
      const both = await Promise.all([p.call("paymentAdd", payment), p.call("paymentAdd", payment)]);
      expect(both).toEqual([{ paidUntil: "2027-02-02" }, { paidUntil: "2027-02-02" }]);
      expect(await db.select().from(shopPayments)).toMatchObject([{ amount: 299_950, adminName: "Faizan" }]);
      const stale = await p.refused("paymentAdd", { ...payment, id: crypto.randomUUID() });
      expect([stale.status, stale.error]).toEqual([409, expect.stringContaining("Someone just changed this shop")]);
    });

    it("cancels the newest payment only, and puts the dates back (days given since stay)", async () => {
      const p = await panel();
      const shopId = (await signUp()).context.business.id;
      await pay(p, shopId);
      pass(1000);
      await pay(p, shopId);
      await p.call("shopGiveDays", { shopId, seenLastDay: "2027-03-02", days: 3 });
      let { payments } = await p.call("shopGet", { shopId });
      expect(payments.map((x) => x.canCancel)).toEqual([true, false]);
      expect((await p.refused("paymentCancel", { paymentId: payments[1]!.id })).status).toBe(409);
      pass(1000);
      await p.call("paymentCancel", { paymentId: payments[0]!.id });
      expect((await p.call("shopGet", { shopId })).lastDay).toBe("2027-02-05");
      await p.refused("paymentCancel", { paymentId: payments[0]!.id });
      ({ payments } = await p.call("shopGet", { shopId }));
      expect(payments.map((x) => [x.cancelled, x.canCancel])).toEqual([
        [true, false],
        [false, true],
      ]);
      await p.call("paymentCancel", { paymentId: payments[1]!.id });
      expect(await p.call("shopGet", { shopId })).toMatchObject({ status: "trial", lastDay: "2027-01-05" });
      expect(await p.call("paymentsTotals", {})).toMatchObject({ receivedThisMonth: 0 });
      expect((await p.call("paymentsList", { page: 1 })).total).toBe(2);
    });

    it("stops by hand at once and starts again; more days need a started shop", async () => {
      const p = await panel();
      const owner = await signUp();
      const shopId = owner.context.business.id;
      await p.refused("shopStop", { shopId, reason: " " });
      await p.call("shopStop", { shopId, reason: "Asked to stop" });
      expect((await api("usersList", [], { device: owner.deviceToken })).statusCode).toBe(403);
      expect(await p.call("shopGet", { shopId })).toMatchObject({
        status: "stopped",
        stoppedByHand: true,
        stopReason: "Asked to stop",
      });
      await p.refused("shopStop", { shopId, reason: "Again" });
      await p.refused("shopGiveDays", { shopId, seenLastDay: "2027-01-02", days: 5 });
      await p.call("shopStart", { shopId });
      expect((await api("usersList", [], { device: owner.deviceToken })).statusCode).toBe(200);
      await p.refused("shopStart", { shopId });
    });

    it("a stopped shop: no new tills, but the owner signs in, sees how to pay, and can sign out", async () => {
      const p = await panel();
      const owner = await signUp();
      const { code } = (await post("/auth/pairing-codes", { pin: "4321" }, auth(tokens(owner)))).json();
      await p.call("shopStop", { shopId: owner.context.business.id, reason: "Not paid" });
      const login = { login: "0300-1234567", password: "secret-pass" };
      const stopped = { code: AUTH_ERROR_CODES.shopStopped };
      expect((await post("/auth/pair", { code })).json()).toMatchObject(stopped);
      expect((await post("/auth/connect", login)).json()).toMatchObject(stopped);
      const signedIn = await post("/auth/sign-in", login);
      expect(signedIn.statusCode).toBe(200);
      const { deviceToken } = signedIn.json();
      expect((await standing(deviceToken)).status).toBe("stopped");
      expect((await post("/auth/sign-out", {}, auth({ device: deviceToken }))).statusCode).toBe(200);
      await p.call("shopStart", { shopId: owner.context.business.id });
      expect((await post("/auth/pair", { code })).statusCode).toBe(200); // the code wasn't used up
    });

    it("keeps every shop working when its standing can't be read", async () => {
      const owner = await signUp();
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await db.execute(sql`RENAME TABLE shop_accounts TO shop_accounts_away`);
      try {
        expect((await api("usersList", [], { device: owner.deviceToken })).statusCode).toBe(200);
        expect(log).toHaveBeenCalled();
      } finally {
        await db.execute(sql`RENAME TABLE shop_accounts_away TO shop_accounts`);
        log.mockRestore();
      }
    });

    it("uses a shop's own price, and lists who is due", async () => {
      const p = await panel();
      await autoStop(p, { autoStop: false });
      const shopId = (await signUp("0300-1111111", "Own Price")).context.business.id;
      await p.call("shopSetPrice", { shopId, monthlyPrice: 2000 });
      await signUp("0300-2222222", "Usual Price");
      await db.update(shopAccounts).set({ trialEndsOn: "2026-12-18" });
      expect(await p.call("paymentsTotals", {})).toEqual({
        receivedThisMonth: 0,
        lateShops: 2,
        lateAmount: 500_000,
        soonShops: 0,
      });
      const { rows } = await p.call("paymentsDue", { view: "late", page: 1 });
      expect(rows.map((r) => r.monthlyPrice).sort()).toEqual([200_000, 300_000]);
      await p.call("shopSetPrice", { shopId, monthlyPrice: null });
      expect(await p.call("shopGet", { shopId })).toMatchObject({ monthlyPrice: 300_000, ownPrice: false });
      await pay(p, shopId, 1);
      await db.update(shopAccounts).set({ paidUntil: "2026-12-24" }).where(eq(shopAccounts.businessId, shopId));
      expect((await p.call("paymentsDue", { view: "soon", page: 1 })).rows).toMatchObject([{ name: "Own Price", daysLeft: 4 }]);
    });

    it("a sign-up that fails leaves no account behind", async () => {
      const res = await post("/auth/sign-up", {
        login: "0300-1234567",
        password: "secret-pass",
        onboarding: { ...shop("X"), owner: {} },
      });
      expect(res.statusCode).toBe(400);
      expect(await db.select().from(shopAccounts)).toEqual([]);
    });
  });

  describe("links for owners", () => {
    it("a new password: works once, signs browsers out, keeps tills", async () => {
      const p = await panel();
      const owner = await signUp();
      const till = await pairTill(tokens(owner));
      const shopId = owner.context.business.id;
      const old = await p.call("passwordLink", { shopId });
      const link = await p.call("passwordLink", { shopId });
      expect(link.phone).toBe("923001234567");
      const tokenOf = (url: string) => url.split("/").pop()!;
      expect(link.url).toMatch(/^https:\/\/app\.example\.pk\/#\/new-password\/[\w-]{43}$/);
      const token = tokenOf(link.url);
      expect((await post("/auth/password-link", { token: tokenOf(old.url) })).statusCode).toBe(400); // replaced
      expect((await post("/auth/password-link", { token })).json()).toEqual({
        shopName: "Al-Karam Medical Store",
        login: "923001234567",
      });
      expect((await post("/auth/password-reset", { token, password: "short" })).statusCode).toBe(400);

      expect((await post("/auth/password-reset", { token, password: "brand-new-pass" })).statusCode).toBe(200);
      expect((await post("/auth/password-reset", { token, password: "another-pass-1" })).statusCode).toBe(400);
      expect((await post("/auth/standing", {}, auth(tokens(owner)))).statusCode).toBe(401);
      expect((await post("/auth/standing", {}, auth({ device: till.deviceToken }))).statusCode).toBe(200);
      expect((await post("/auth/sign-in", { login: "0300-1234567", password: "secret-pass" })).statusCode).toBe(401);
      expect((await post("/auth/sign-in", { login: "0300-1234567", password: "brand-new-pass" })).statusCode).toBe(200);
    });

    it("stops working after a day, and one kind of link doesn't open another", async () => {
      const p = await panel();
      const owner = await signUp();
      const { url } = await p.call("passwordLink", { shopId: owner.context.business.id });
      const token = url.split("/").pop()!;
      expect((await raw("enrolStart", { link: token })).statusCode).toBe(400);
      expect((await post("/auth/invite", { token })).statusCode).toBe(400);
      pass(DAY);
      expect((await post("/auth/password-reset", { token, password: "brand-new-pass" })).statusCode).toBe(400);
    });

    it("invites a new shop, filled in for the owner, and ends with the sign-up", async () => {
      const p = await panel();
      const about = { shopName: "Bilal Mobile", ownerName: "Bilal", login: "0345 1112223" };
      const { url, phone } = await p.call("shopInvite", about);
      expect(phone).toBe("923451112223");
      const token = url.split("/").pop()!;
      expect((await post("/auth/invite", { token })).json()).toEqual({ ...about, login: "923451112223" });
      const res = await post("/auth/sign-up", {
        login: "0345 1112223",
        password: "secret-pass",
        onboarding: shop("Bilal Mobile"),
        invite: token,
      });
      expect(res.statusCode, res.body).toBe(200);
      expect((await post("/auth/invite", { token })).statusCode).toBe(400);
      expect((await p.refused("shopInvite", about)).status).toBe(409);
      await p.refused("shopInvite", { ...about, login: "not a phone" });
    });
  });

  it("tells anyone how to reach us, and nothing else", async () => {
    expect((await post("/auth/contact", {})).json()).toEqual({ whatsApp: "" });
    await autoStop(await panel());
    expect((await post("/auth/contact", {})).json()).toEqual({ whatsApp: "923001234567" });
  });

  describe("PIN help", () => {
    it("reads what the till asked, knows an online shop, and gives the code only with a note of the check", async () => {
      const p = await panel();
      const owner = await signUp();
      const ask = (businessId: string) =>
        askPinHelp(pinKeys.publicKey, {
          businessId,
          shopName: "Says Who",
          ownerName: "Aslam",
          till: "Counter (A)",
          askedAt: Date.now(),
        });
      const online = ask(owner.context.business.id);
      expect(await p.call("pinHelpRead", { message: online.message })).toMatchObject({
        shopName: "Al-Karam Medical Store",
        till: "Counter (A)",
        shop: { id: owner.context.business.id, login: "923001234567" },
      });
      const offline = ask(crypto.randomUUID());
      expect(await p.call("pinHelpRead", { message: offline.message })).toMatchObject({ shopName: "Says Who", shop: null });
      await p.refused("pinHelpCode", { message: online.message, checked: "" });
      pass(1000);
      expect(await p.call("pinHelpCode", { message: online.message, checked: "Called the owner" })).toEqual({
        code: online.code,
      });
      expect((await p.refused("pinHelpRead", { message: "hello" })).error).toContain("isn't a message from the app");
      const { rows } = await p.call("activityList", { page: 1 });
      expect(rows[0]!.summary).toContain("Checked: Called the owner");
      expect(JSON.stringify(rows)).not.toContain(online.code);
    });
  });

  describe("team", () => {
    async function withSupport() {
      const boss = await panel();
      pass(1000); // the team is listed in the order people joined
      const { url } = await boss.call("teamInvite", { name: "Sana", email: "Sana@example.pk", role: "support" });
      expect(url).toMatch(/^https:\/\/app\.example\.pk\/admin\/#\/join\//);
      const link = url.split("/").pop()!;
      const start = (await raw("enrolStart", { link })).json().result;
      expect([start.name, start.email]).toEqual(["Sana", "sana@example.pk"]);
      const sana = await enrol({ link }, "Sana", "someone-else@example.pk");
      expect(sana.user).toMatchObject({ email: "sana@example.pk", role: "support" }); // the link decides who it is
      expect((await raw("enrolStart", { link })).statusCode).toBe(400);
      return { boss, sana: await panel(sana.cookie), sanaId: sana.user.id };
    }

    it("support sees shops and writes notes, and is refused everything that is for admins", async () => {
      const { sana } = await withSupport();
      const shopId = (await signUp()).context.business.id;
      await sana.call("noteAdd", { shopId, text: "Will pay on Friday" });
      expect((await sana.call("shopGet", { shopId })).notes).toMatchObject([{ text: "Will pay on Friday", adminName: "Sana" }]);
      for (const call of ADMIN_ONLY) {
        const res = await raw(call, {}, sana.cookie);
        expect([call, res.statusCode, res.json().error]).toEqual([call, 403, "Only an admin can do this."]);
      }
    });

    it("removing someone signs them out at once; inviting them again makes them choose a new password", async () => {
      const { boss, sana, sanaId } = await withSupport();
      await boss.call("teamRemove", { adminId: sanaId });
      expect((await raw("home", {}, sana.cookie)).json().code).toBe(ADMIN_SIGNED_OUT);
      expect((await boss.call("teamList", {})).map((m) => m.name)).toEqual(["Faizan"]);
      await boss.call("teamInvite", { name: "Sana", email: "sana@example.pk", role: "admin" });
      expect((await raw("signIn", { email: "sana@example.pk", password: PASSWORD, code: "123456" })).statusCode).toBe(401);
      expect((await boss.call("teamList", {}))[1]).toMatchObject({ name: "Sana", invited: true, role: "admin" });
      expect((await boss.refused("teamInvite", { name: "S", email: "sana@example.pk", role: "admin" })).status).toBe(409);
    });

    it("nobody changes their own role or removes themselves, so an admin always stays", async () => {
      const { boss, sanaId } = await withSupport();
      const me = (await boss.call("teamList", {})).find((m) => m.isYou)!;
      await boss.refused("teamRemove", { adminId: me.id });
      await boss.refused("teamSetRole", { adminId: me.id, role: "support" });
      await boss.call("teamSetRole", { adminId: sanaId, role: "admin" });
      expect((await boss.call("teamList", {})).map((m) => m.role)).toEqual(["admin", "admin"]);
    });

    it("notes every change with who did it", async () => {
      const { boss } = await withSupport();
      pass(1000);
      await autoStop(boss);
      const { rows } = await boss.call("activityList", { page: 1 });
      expect(rows[0]).toMatchObject({ adminName: "Faizan", summary: expect.stringContaining("autoStop: - → true") });
      expect((await db.select().from(adminActivity)).length).toBe(rows.length);
      expect(await boss.call("settingsGet", {})).toMatchObject({ autoStop: true, monthlyPrice: 3000, whatsApp: "923001234567" });
      await boss.refused("settingsSave", { ...(await boss.call("settingsGet", {})), whatsApp: "12" });
      await boss.refused("settingsSave", { ...(await boss.call("settingsGet", {})), trialDays: 0 });
    });
  });

  it("shows how much old sync history could be cleaned, the biggest shops first", async () => {
    const p = await panel();
    expect(await p.call("oldHistory", {})).toEqual({ rows: 0, bytes: 0, checkedAt: null, shops: [] });
    const count = async (login: string, name: string, rowCount: number, checkedAt: number) => {
      const businessId = (await signUp(login, name)).context.business.id;
      await db
        .insert(syncCleanups)
        .values({ businessId, oldSeq: 0, markSeq: 0, markAt: 0, rowCount, byteCount: rowCount * 100, checkedAt });
      return { id: businessId, name, rows: rowCount, bytes: rowCount * 100 };
    };
    const small = await count("0300-1111111", "Small", 5, 1000);
    const big = await count("0300-2222222", "Big", 50, 2000);
    await count("0300-3333333", "Nothing old", 0, 3000);
    expect(await p.call("oldHistory", {})).toEqual({ rows: 55, bytes: 5500, checkedAt: 3000, shops: [big, small] });
  });

  it("limits how fast one address can try to sign in, and nothing else", async () => {
    const limited = await buildServer({
      db,
      admin: { secret: Buffer.alloc(32, 7), setupCode: SETUP_CODE, panelUrl: "", signInRateLimit: 3 },
    });
    const ask = (call: string, input: unknown) =>
      limited.inject({ method: "POST", url: `/admin-api/${call}`, payload: input as object, headers: { [ADMIN_HEADER]: "1" } });
    const tries = { email: "nobody@example.pk", password: "wrong", code: "000000" };
    const signIns = [];
    for (let i = 0; i < 4; i++) signIns.push((await ask("signIn", tries)).statusCode);
    expect(signIns).toEqual([401, 401, 401, 429]);
    for (let i = 0; i < 12; i++) {
      expect((await ask("session", {})).statusCode).toBe(200);
      expect((await ask("home", {})).statusCode).toBe(401);
    }
    await limited.close();
  });
});
