import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { createTestDb } from "@business-suite/core/test-utils";
import { accounts, auditLog, businesses, items, sales, warehouses } from "@business-suite/db/schema-mysql";
import { fbrAttempts, fbrKeys } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { createSale, FbrNoAnswer, updateTaxSettings, type Db, type FbrInvoice } from "@business-suite/core";
import { buildServer } from "./app";
import { createFbrServer, decryptFbrKey, encryptFbrKey, parseFbrSecret, type FbrServer } from "./fbr";
import { testClient } from "./test-client";

const SECRET = "11".repeat(32);
const KEY = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const VALID = (no: string) =>
  JSON.stringify({
    invoiceNumber: no,
    validationResponse: { statusCode: "00", status: "Valid", invoiceStatuses: [{ itemSNo: "1", statusCode: "00" }] },
  });

/** A fake PRAL gateway: answers by path (default: key valid, bill valid); records every request. */
function fakeGateway() {
  const requests: { path: string; auth: string | undefined; body: string }[] = [];
  const answers = new Map<string, (res: ServerResponse) => void>();
  const server: Server = createServer((req: IncomingMessage, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests.push({ path: req.url!, auth: req.headers.authorization, body });
      const answer = answers.get(req.url!);
      if (answer) return answer(res);
      if (req.headers.authorization !== `Bearer ${KEY}`) return res.writeHead(401).end();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(req.url!.startsWith("/pdi/") ? "[]" : VALID("7000007DI1747119701593"));
    });
  });
  return {
    requests,
    answers,
    start: () =>
      new Promise<string>((ok) =>
        server.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
      ),
    stop: () => new Promise<void>((ok) => (server.closeAllConnections(), server.close(() => ok()))),
  };
}

describe("FBR on the server (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;
  let gateway: ReturnType<typeof fakeGateway>;
  let fbr: FbrServer;
  let fbrGateway: string;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    gateway = fakeGateway();
    fbrGateway = await gateway.start();
    fbr = createFbrServer(db, { secret: SECRET, serverAddress: "203.0.113.7", gateway: fbrGateway, timeoutMs: 500 });
    app = await buildServer({ db, authRateLimit: 1000, fbr });
  });
  afterEach(async () => {
    await app.close();
    await gateway.stop();
  });

  const { api, result, signUp } = testClient(() => app);
  const owner = async () => {
    const creds = await signUp();
    return { creds, tokens: { device: creds.deviceToken, session: creds.sessionToken } };
  };

  it("keys are encrypted for one business and environment; a wrong secret is refused at startup", () => {
    const secret = parseFbrSecret(SECRET);
    const stored = encryptFbrKey(secret, "biz-1", "live", KEY);
    expect(stored).not.toContain(KEY);
    expect(decryptFbrKey(secret, "biz-1", "live", stored)).toBe(KEY);
    expect(() => decryptFbrKey(secret, "biz-2", "live", stored)).toThrow();
    expect(() => decryptFbrKey(secret, "biz-1", "sandbox", stored)).toThrow();
    expect(() => parseFbrSecret("too-short")).toThrow("FBR_SECRET_KEY must be 32 bytes");
  });

  it("saving a key: checked with FBR first, stored encrypted, only its last four shown", async () => {
    const { creds, tokens } = await owner();
    expect(await result("fbrStatus", [], tokens)).toEqual({
      mode: "off",
      keys: { sandbox: null, live: null },
      serverAddress: "203.0.113.7",
      tests: [],
    });

    const wrong = await api("fbrSaveKey", [{ env: "live", key: "x".repeat(30) }], tokens);
    expect([wrong.statusCode, wrong.json().error]).toEqual([
      400,
      "FBR didn't accept this key. Check you copied the whole key, and that FBR has this shop's server address.",
    ]);

    // Pasted with a line break: still the same key.
    const setup = await result("fbrSaveKey", [{ env: "live", key: ` ${KEY.slice(0, 10)}\n${KEY.slice(10)} ` }], tokens);
    expect(setup.keys).toEqual({ sandbox: null, live: "7890" });
    expect(gateway.requests.at(-1)).toMatchObject({ path: "/pdi/v1/provinces", auth: `Bearer ${KEY}` });
    const [row] = await db.select().from(fbrKeys).where(eq(fbrKeys.businessId, creds.context.business.id));
    expect(row!.secret).not.toContain(KEY);
    expect(row!.createdBy).toBe(creds.user!.id);
    // Saving again replaces it.
    await result("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
    expect(await db.select().from(fbrKeys)).toHaveLength(1);
  });

  it("FBR unreachable or failing: the key isn't saved", async () => {
    const { tokens } = await owner();
    gateway.answers.set("/pdi/v1/provinces", (res) => res.writeHead(503).end());
    const down = await api("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
    expect(down.json().error).toBe("FBR couldn't check the key right now. Try again in a few minutes.");
    gateway.answers.set("/pdi/v1/provinces", () => undefined); // never answers
    const slow = await api("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
    expect(slow.json().error).toBe("Couldn't reach FBR to check the key. Try again in a few minutes.");
    expect(await db.select().from(fbrKeys)).toHaveLength(0);
  });

  it("mode needs its key; removing the key in use stops sending", async () => {
    const { tokens } = await owner();
    const noKey = await api("fbrSetMode", [{ mode: "live" }], tokens);
    expect(noKey.json().error).toBe("Save your FBR production key first.");
    await result("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
    expect((await result("fbrSetMode", [{ mode: "live" }], tokens)).mode).toBe("live");
    expect(await result("fbrRemoveKey", ["live"], tokens)).toMatchObject({ mode: "off", keys: { live: null } });
    expect((await api("fbrRemoveKey", ["production"], tokens)).json().error).toBe("Unknown FBR key.");
  });

  it("only the owner sets up FBR; a server without FBR_SECRET_KEY refuses plainly", async () => {
    const { tokens } = await owner();
    const sana = await result("usersCreate", [{ name: "Sana", role: "admin", pin: "2222" }], tokens);
    const login = await api("usersVerifyPin", [{ userId: sana.id, pin: "2222" }], { device: tokens.device });
    const admin = { device: tokens.device, session: login.headers["x-session-token"] as string };
    expect((await api("fbrStatus", [], admin)).statusCode).toBe(403);

    const plain = await buildServer({ db, authRateLimit: 1000 });
    const res = await plain.inject({
      method: "POST",
      url: "/api/fbr:status",
      payload: { args: [] },
      headers: { authorization: `Bearer ${tokens.device}`, "x-session-token": tokens.session },
    });
    expect(res.json().error).toBe("Set up FBR in your online shop.");
    await plain.close();
  });

  describe("FBR's lists and sandbox tests", () => {
    const UNITS = JSON.stringify([
      { uoM_ID: 13, description: "KG" },
      { uoM_ID: 77, description: "Square Metre" },
    ]);
    const listCalls = () => gateway.requests.filter((r) => r.path === "/pdi/v1/uom").length;

    it("a list is read from FBR once a day for every shop; the old copy is used when FBR is down", async () => {
      const { creds, tokens } = await owner();
      expect((await api("fbrLookup", [{ list: "units" }], tokens)).json().error).toBe("Save your FBR key first.");
      await result("fbrSaveKey", [{ env: "sandbox", key: KEY }], tokens);
      gateway.answers.set("/pdi/v1/uom", (res) => res.writeHead(200).end(UNITS));
      const units = [
        { id: "13", label: "KG" },
        { id: "77", label: "Square Metre" },
      ];
      expect(await result("fbrLookup", [{ list: "units" }], tokens)).toEqual(units);
      expect(await result("fbrLookup", [{ list: "units" }], tokens)).toEqual(units);
      expect(listCalls()).toBe(1);

      // A copy that is out of date: FBR is asked again, and its old answer is used while FBR is down.
      const stale = createFbrServer(db, { secret: SECRET, gateway: fbrGateway, timeoutMs: 500, listTtlMs: 0 });
      await stale.lookup(creds.context.business.id, { list: "units" });
      gateway.answers.set("/pdi/v1/uom", (res) => res.writeHead(503).end());
      expect(await stale.lookup(creds.context.business.id, { list: "units" })).toEqual(units);
      expect(listCalls()).toBe(3);
    });

    it("FBR down with no copy yet: a plain message", async () => {
      const { tokens } = await owner();
      await result("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
      gateway.answers.set("/pdi/v1/itemdesccode", (res) => res.writeHead(500).end());
      expect((await api("fbrLookup", [{ list: "hsCodes" }], tokens)).json().error).toBe(
        "Couldn't get FBR's list. Try again in a few minutes.",
      );
    });

    it("a sandbox test goes to FBR's sandbox address with the case's id, and is in the activity log", async () => {
      const { creds, tokens } = await owner();
      await db
        .update(businesses)
        .set({ ntn: "8885801-2", province: "sindh" })
        .where(eq(businesses.id, creds.context.business.id));
      await result("fbrSaveKey", [{ env: "sandbox", key: KEY }], tokens);
      expect(await result("fbrRunTest", ["SN002"], tokens)).toMatchObject({ scenario: "SN002", outcome: "passed" });
      const call = gateway.requests.at(-1)!;
      expect(call.path).toBe("/di_data/v1/di/postinvoicedata_sb");
      expect(JSON.parse(call.body)).toMatchObject({ scenarioId: "SN002", buyerRegistrationType: "Unregistered" });
      const [log] = await db.select().from(fbrAttempts).where(eq(fbrAttempts.businessId, creds.context.business.id));
      expect(log).toMatchObject({ env: "sandbox", saleId: null, outcome: "accepted" });
      // The first sandbox key started testing; each test's latest result comes back with the status.
      gateway.answers.set("/di_data/v1/di/postinvoicedata_sb", (res) => res.writeHead(503).end());
      await result("fbrRunTest", ["SN002"], tokens);
      await result("fbrRunTest", ["SN001"], tokens);
      const setup = await result("fbrStatus", [], tokens);
      expect(setup.mode).toBe("sandbox");
      expect(setup.tests.map((r: { scenario: string; outcome: string }) => [r.scenario, r.outcome]).sort()).toEqual([
        ["SN001", "no-answer"],
        ["SN002", "no-answer"],
      ]);
    });
  });

  describe("sending", () => {
    async function liveShopWithBill() {
      const { creds, tokens } = await owner();
      const businessId = creds.context.business.id;
      await db.update(businesses).set({ ntn: "8885801-2", province: "sindh" }).where(eq(businesses.id, businessId));
      await updateTaxSettings(db as unknown as Db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
      await result("fbrSaveKey", [{ env: "live", key: KEY }], tokens);
      await result("fbrSetMode", [{ mode: "live" }], tokens);
      const itemId = crypto.randomUUID();
      await db.insert(items).values({ id: itemId, businessId, name: "Soap", salePrice: 10000, hsnCode: "3401.1100" });
      const [warehouse] = await db.select().from(warehouses).where(eq(warehouses.businessId, businessId));
      const [cash] = await db.select().from(accounts).where(eq(accounts.businessId, businessId));
      const sale = await createSale(
        db as unknown as Db,
        { businessId, warehouseId: warehouse!.id, amountReceived: 1180, receivingAccountId: cash!.id },
        { partyId: null, date: Date.now(), channel: "pos", items: [{ itemId, qty: 10, unitPrice: 100 }] },
      );
      return { businessId, saleId: sale.id, tokens };
    }
    const saleRow = async (id: string) => (await db.select().from(sales).where(eq(sales.id, id)))[0]!;
    const waitFor = async (check: () => Promise<boolean>) => {
      for (let i = 0; i < 100 && !(await check()); i++) await new Promise((r) => setTimeout(r, 20));
    };

    it("the worker validates then posts once with the shop's key, saves FBR's number and logs both calls without the key", async () => {
      const { businessId, saleId } = await liveShopWithBill();
      const stop = fbr.startWorker({ intervalMs: 60_000 });
      await waitFor(async () => (await saleRow(saleId)).fbrStatus === "sent");
      stop();
      expect(await saleRow(saleId)).toMatchObject({ fbrStatus: "sent", fbrInvoiceNo: "7000007DI1747119701593" });
      const calls = gateway.requests.filter((r) => r.path.startsWith("/di_data/"));
      expect(calls.map((r) => r.path)).toEqual(["/di_data/v1/di/validateinvoicedata", "/di_data/v1/di/postinvoicedata"]);
      expect(calls.every((r) => r.auth === `Bearer ${KEY}`)).toBe(true);
      const sent = JSON.parse(calls[1]!.body) as FbrInvoice;
      expect(sent).toMatchObject({ sellerNTNCNIC: "8885801", sellerProvince: "SINDH" });
      expect(sent).not.toHaveProperty("scenarioId");
      const logs = await db.select().from(fbrAttempts).where(eq(fbrAttempts.businessId, businessId));
      expect(logs.map((l) => [l.step, l.httpStatus, l.outcome]).sort()).toEqual([
        ["post", 200, "accepted"],
        ["validate", 200, "accepted"],
      ]);
      expect(JSON.stringify(logs)).not.toContain(KEY);
    });

    it("another server process holding the send lock: this one sends nothing", async () => {
      const { saleId } = await liveShopWithBill();
      const other = await db.$client.getConnection();
      await other.query("SELECT GET_LOCK('bs_fbr_sender', 0)");
      const errors: unknown[] = [];
      const stop = fbr.startWorker({ intervalMs: 60_000, onError: (e) => errors.push(e) });
      await new Promise((r) => setTimeout(r, 300));
      stop();
      await other.query("SELECT RELEASE_LOCK('bs_fbr_sender')");
      other.release();
      expect(errors).toEqual([]);
      expect((await saleRow(saleId)).fbrStatus).toBe("pending");
      expect(gateway.requests.filter((r) => r.path.startsWith("/di_data/"))).toEqual([]);
    });

    it("no answer: a refused connection was never sent; a timeout after posting may have been", async () => {
      // A port nothing listens on: connection refused.
      const spare = createServer();
      const port = await new Promise<number>((ok) =>
        spare.listen(0, "127.0.0.1", () => ok((spare.address() as AddressInfo).port)),
      );
      await new Promise((ok) => spare.close(ok));
      const closed = createFbrServer(db, { secret: SECRET, gateway: `http://127.0.0.1:${port}`, timeoutMs: 500 });
      const invoice = {} as FbrInvoice;
      const refused = await closed.sender.call("live", "post", invoice, KEY).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(FbrNoAnswer);
      expect((refused as FbrNoAnswer).maybeSent).toBe(false);

      gateway.answers.set("/di_data/v1/di/postinvoicedata", () => undefined);
      const slow = await fbr.sender.call("live", "post", invoice, KEY).catch((e: unknown) => e);
      expect(slow).toBeInstanceOf(FbrNoAnswer);
      expect((slow as FbrNoAnswer).maybeSent).toBe(true);
    });

    it("a post that times out becomes unknown and is never posted again; the owner marks it sent from FBR's portal", async () => {
      const { saleId, tokens } = await liveShopWithBill();
      gateway.answers.set("/di_data/v1/di/postinvoicedata", () => undefined);
      const stop = fbr.startWorker({ intervalMs: 60_000 });
      await waitFor(async () => (await saleRow(saleId)).fbrStatus === "unknown");
      stop();
      expect((await saleRow(saleId)).fbrStatus).toBe("unknown");
      const posts = () => gateway.requests.filter((r) => r.path === "/di_data/v1/di/postinvoicedata").length;
      expect(posts()).toBe(1);
      fbr.startWorker({ intervalMs: 60_000 })();
      await new Promise((r) => setTimeout(r, 200));
      expect(posts()).toBe(1);

      await result("fbrMarkSent", [{ saleId, fbrInvoiceNo: "7000007di1747119701594" }], tokens);
      expect(await saleRow(saleId)).toMatchObject({ fbrStatus: "sent", fbrInvoiceNo: "7000007DI1747119701594" });

      // FBR has it now: no delete here, only "I cancelled it on FBR", which is logged.
      const why = { reason: "mistake" };
      const refused = await api("salesVoid", [saleId, why], tokens);
      expect(refused.json().error).toContain("Cancel it on FBR first");
      await result("fbrCancelCheck", [saleId], tokens);
      await result("fbrCancel", [saleId, why], tokens);
      const row = await saleRow(saleId);
      expect(row).toMatchObject({ fbrStatus: "cancelled", fbrInvoiceNo: "7000007DI1747119701594", voidReason: "mistake" });
      expect(row.voidedAt).not.toBeNull();
      const log = await db.select().from(auditLog).where(eq(auditLog.entityId, saleId));
      expect(log.map((l) => l.action)).toContain("fbr.cancel");
    });
  });
});
