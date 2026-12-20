import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestDb } from "@business-suite/core/test-utils";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { API_CHANNELS, AUTH_ERROR_CODES, ApiHttpError, createApi, createHttpTransport, type AuthErrorCode } from "@business-suite/api";
import { shopAccounts } from "@business-suite/db/server";
import { buildServer } from "./app";
import { shop } from "./test-client";

/** The web app's transport (packages/api/src/http.ts) against a real listening server: real fetch, real headers. */
describe("web transport ↔ server (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;
  let baseUrl: string;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
    baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
  });
  afterEach(() => app.close());

  /** One browser: its stored device token, what the transport reported, and the typed API. */
  function browser(url = baseUrl) {
    let stored: string | null = null;
    const events: { reachable: boolean[]; auth: AuthErrorCode[] } = { reachable: [], auth: [] };
    const transport = createHttpTransport({
      baseUrl: url,
      deviceToken: { get: () => stored, set: (t) => void (stored = t) },
      onReachable: (r) => events.reachable.push(r),
      onAuthError: (code) => events.auth.push(code),
    });
    return { transport, api: createApi(transport.invoke), events, token: () => stored };
  }

  const signUp = (b: ReturnType<typeof browser>) =>
    b.transport.signUp({ login: "0300-1234567", password: "secret-pass", onboarding: shop("Al-Karam Medical Store") });

  it("signs up, keeps the device, and carries the PIN session the server hands back", async () => {
    const b = browser();
    const created = await signUp(b);
    expect(b.token()).toBe(created.deviceToken);
    expect(await b.api.getDashboardSummary()).toBeTruthy();

    // The owner adds a cashier; the cashier's PIN login switches the session to them.
    await b.api.createUser({ name: "Bilal", role: "cashier", pin: "1111" });
    const bilal = (await b.api.listUsers()).find((u) => u.name === "Bilal")!;
    expect(await b.api.verifyUserPin({ userId: bilal.id, pin: "1111" })).toMatchObject({ name: "Bilal" });
    const refused = await b.api.getProfitReport(0, Date.now()).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ApiHttpError);
    expect(refused).toMatchObject({ status: 403, code: undefined });
    expect(b.events.auth).toEqual([]);
  });

  it("after logout (or an expired session) the next call says to log in again, and the device stays", async () => {
    const b = browser();
    await signUp(b);
    await b.api.logout();
    const refused = await b.api.getDashboardSummary().catch((e: unknown) => e);
    expect(refused).toMatchObject({ status: 403, code: AUTH_ERROR_CODES.loginNeeded });
    expect(b.events.auth).toEqual([AUTH_ERROR_CODES.loginNeeded]);
    // The PIN screen still works: the device is signed in.
    expect((await b.api.listUsers()).map((u) => u.name)).toEqual(["Aslam"]);
  });

  it("signing out of the browser removes the device on the server, so a copied token is useless", async () => {
    const b = browser();
    const { deviceToken } = await signUp(b);
    await b.transport.signOut();
    expect(b.token()).toBeNull();

    // Someone who copied the old token before the sign-out.
    const codes: AuthErrorCode[] = [];
    const copied = createHttpTransport({ baseUrl, deviceToken: { get: () => deviceToken!, set: () => {} }, onAuthError: (c) => codes.push(c) });
    const refused = await createApi(copied.invoke)
      .listUsers()
      .catch((e: unknown) => e);
    expect(refused).toMatchObject({ status: 401, code: AUTH_ERROR_CODES.deviceSignedOut });
    expect(codes).toEqual([AUTH_ERROR_CODES.deviceSignedOut]);

    // Signing in again makes this browser a new device.
    const again = await b.transport.signIn({ login: "03001234567", password: "secret-pass" });
    expect(again.device.code).toBe("B");
    expect(b.token()).toBe(again.deviceToken);
  });

  it("a stopped shop signs nobody out: it sees how it stands, and the same person carries on once it's open", async () => {
    const b = browser();
    const { context } = await signUp(b);
    const shopId = context.business.id;
    await db.insert(shopAccounts).values({ businessId: shopId, stoppedAt: 1 });
    const refused = await b.api.getDashboardSummary().catch((e: unknown) => e);
    expect(refused).toMatchObject({ status: 403, code: AUTH_ERROR_CODES.shopStopped });
    expect(b.events.auth).toEqual([AUTH_ERROR_CODES.shopStopped]);
    expect(await b.transport.standing()).toMatchObject({ status: "stopped", shopName: "Al-Karam Medical Store" });
    await db.update(shopAccounts).set({ stoppedAt: null });
    expect(await b.api.getDashboardSummary()).toBeTruthy();
  });

  it("a revoked device forgets its token on the next call", async () => {
    const b = browser();
    await signUp(b);
    const other = browser();
    const second = await other.transport.signIn({ login: "03001234567", password: "secret-pass" });
    await b.api.listUsers(); // still fine
    // The owner, on the first browser, removes the second one.
    const owner = { authorization: `Bearer ${b.token()}` };
    const pin = await app.inject({
      method: "POST",
      url: `/api/${API_CHANNELS.usersVerifyPin}`,
      headers: owner,
      payload: { args: [{ userId: second.user!.id, pin: "4321" }] },
    });
    const res = await app.inject({
      method: "POST",
      url: `/auth/devices/${second.device.id}/revoke`,
      headers: { ...owner, "x-session-token": pin.headers["x-session-token"] as string },
    });
    expect(res.statusCode, res.body).toBe(200);

    await expect(other.api.listUsers()).rejects.toMatchObject({ code: AUTH_ERROR_CODES.deviceSignedOut });
    expect(other.token()).toBeNull();
  });

  it("an unreachable server reads as offline, with a message for the shopkeeper", async () => {
    const b = browser("http://127.0.0.1:1");
    const failed = await b.api.listUsers().catch((e: unknown) => e);
    expect(failed).toMatchObject({ status: 0 });
    expect((failed as Error).message).toMatch(/Can't reach the server/);
    expect(b.events.reachable).toEqual([false]);
  });
});
