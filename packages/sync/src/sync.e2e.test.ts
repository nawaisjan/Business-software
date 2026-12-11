import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import type Database from "better-sqlite3";
import mysql from "mysql2/promise";
import { createTestDb } from "@business-suite/core/test-utils";
import { completeOnboarding, createDevice, getOnboardingStatus, type Db } from "@business-suite/core";
import { API_CHANNELS, type ChannelName } from "@business-suite/api";
import { createService, type PlatformHandlers, type Session } from "@business-suite/api/service";
import {
  bootstrap,
  differencesOnline,
  goOnlineRows,
  pullOnce,
  pushOnce,
  startFirstUpload,
  syncNow,
  waitingCount,
} from "./client";
import type { SyncTransport } from "./protocol";

/**
 * End to end (plans/research/sync-engine.md): the real server as its own process on MariaDB,
 * the web as the owner's browser, and two tills on their own SQLite databases running the same
 * service the desktop runs. They work offline, then sync; everyone must end up with the same data.
 */

const serverDir = path.resolve(fileURLToPath(import.meta.url), "../../../../apps/server");
const DATABASE = "bs_sync_e2e";
const PORT = 4100 + Math.floor(Math.random() * 800);
const base = `http://127.0.0.1:${PORT}`;
const OWNER_PIN = "4321";

let server: ChildProcess;
let serverLog = "";
let admin: mysql.Connection;

function databaseUrl(database: string) {
  const url = process.env.TEST_MARIADB_URL;
  if (url) return `${url.replace(/\/[^/]*$/, "")}/${database}`;
  return `mysql://${userInfo().username}@localhost/${database}?socketPath=${process.env.TEST_MARIADB_SOCKET ?? "/tmp/mysql.sock"}`;
}

async function http<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(base + url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${url}: ${res.status} ${json.error}`);
  return json;
}

/** A till's way to the server, with its device token. `dropNextReply` loses the next push's answer (a dropped connection). */
function transportFor(deviceToken: string) {
  const state = { dropNextReply: false };
  const send: SyncTransport = async (url, body) => {
    const reply = await http<never>(url, body, { authorization: `Bearer ${deviceToken}` });
    if (state.dropNextReply && url === "/sync/push") {
      state.dropNextReply = false;
      throw new Error("Connection lost");
    }
    return reply;
  };
  return { send, state };
}

interface Owner {
  deviceToken: string;
  sessionToken: string;
  user: { id: string };
  context: { business: { id: string }; cashAccountId: string };
}
let owner: Owner;

/** The owner in a browser: the server's API. */
const web = <T = any>(channel: ChannelName, ...args: unknown[]) =>
  http<{ result: T }>(
    `/api/${API_CHANNELS[channel]}`,
    { args },
    { authorization: `Bearer ${owner.deviceToken}`, "x-session-token": owner.sessionToken },
  ).then((r) => r.result);

const offline: PlatformHandlers<null> = new Proxy({} as PlatformHandlers<null>, {
  get: () => () => {
    throw new Error("Not used in this test.");
  },
});

/** A new till: paired, first download, owner logged in with the PIN — then the desktop's own service. */
async function newTill(name: string) {
  const { code } = await http<{ code: string }>(
    "/auth/pairing-codes",
    { pin: OWNER_PIN },
    { authorization: `Bearer ${owner.deviceToken}`, "x-session-token": owner.sessionToken },
  );
  const paired = await http<{ deviceToken: string; device: { id: string; code: string } }>("/auth/pair", {
    code,
    deviceName: name,
  });
  const db = await createTestDb();
  const { send, state } = transportFor(paired.deviceToken);
  await bootstrap(db, send, paired.device.id, 7);
  const service = createService(db, offline);
  const session: Session = { context: await getOnboardingStatus(db), user: null, device: paired.device };
  await service.call("usersVerifyPin", session, null, [{ userId: owner.user.id, pin: OWNER_PIN }]);
  return {
    db,
    code: paired.device.code,
    state,
    send,
    call: <T = any>(channel: ChannelName, ...args: unknown[]) => service.call(channel, session, null, args) as Promise<T>,
    /** Small pages, so paging is exercised in both directions. */
    sync: () => syncNow(db, send, { limit: 5, pullLimit: 9 }),
  };
}
type Till = Awaited<ReturnType<typeof newTill>>;

const sqlite = (db: Db) => db.$client as unknown as Database.Database;
const outboxSize = (db: Db) => (sqlite(db).prepare("SELECT COUNT(*) AS n FROM sync_queue").get() as { n: number }).n;

/** What every copy must agree on. */
async function picture(read: <T = any>(channel: ChannelName, ...args: unknown[]) => Promise<T>) {
  const items = await read<{ id: string; name: string; salePrice: number; currentStock: number }[]>("itemsList");
  const parties = await read<{ name: string; phone: string | null; balance: number }[]>("partiesList");
  const { rows: sales } = await read<{ rows: { invoiceNumber: string; total: number }[] }>(
    "salesList",
    0,
    Date.now() + 86_400_000,
  );
  return {
    items: items
      .map((i) => ({ name: i.name, salePrice: i.salePrice, stock: i.currentStock }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    parties: parties
      .map((p) => ({ name: p.name, phone: p.phone, balance: p.balance }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    sales: sales.map((s) => `${s.invoiceNumber} ${s.total}`).sort(),
  };
}

describe("sync end to end: two tills and the web", () => {
  let b: Till;
  let c: Till;
  let panadolId: string;

  beforeAll(async () => {
    const url = new URL(databaseUrl(""));
    admin = await mysql.createConnection(
      process.env.TEST_MARIADB_URL
        ? { uri: databaseUrl("") }
        : { socketPath: url.searchParams.get("socketPath")!, user: userInfo().username },
    );
    await admin.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``);
    await admin.query(`CREATE DATABASE \`${DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    server = spawn(path.join(serverDir, "node_modules/.bin/tsx"), ["--conditions=mysql", "src/main.ts"], {
      cwd: serverDir,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: undefined,
        DATABASE_URL: databaseUrl(DATABASE),
        PORT: String(PORT),
        HOST: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout!.on("data", (d) => (serverLog = (serverLog + d).slice(-4000)));
    server.stderr!.on("data", (d) => (serverLog = (serverLog + d).slice(-4000)));
    for (let i = 0; ; i++) {
      if (
        await fetch(`${base}/health`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      if (i > 200 || server.exitCode != null) throw new Error(`The server didn't start:\n${serverLog}`);
      await new Promise((r) => setTimeout(r, 150));
    }

    owner = await http<Owner>("/auth/sign-up", {
      login: "0300-1234567",
      password: "secret-pass",
      onboarding: {
        language: "en",
        businessName: "Al-Karam Medical Store",
        businessType: "pharmacy",
        owner: { name: "Aslam", pin: OWNER_PIN },
      },
    });
    panadolId = (
      await web<{ id: string }>("itemsCreate", { name: "Panadol", salePrice: 35, purchasePrice: 25, openingStock: 10 })
    ).id;
    await web("partiesCreate", { name: "Ali", type: "customer", phone: "0300 1111111", openingBalance: 500 });
    b = await newTill("Counter 2");
    c = await newTill("Counter 3");
  });

  afterAll(async () => {
    server?.kill();
    await admin?.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``);
    await admin?.end();
  });

  it("gives a new till the whole shop on its first sync, with nothing left to send", async () => {
    expect([b.code, c.code]).toEqual(["B", "C"]);
    expect(await picture(b.call)).toEqual(await picture(web));
    expect((await picture(b.call)).items).toEqual([{ name: "Panadol", salePrice: 3500, stock: 10 }]);
    // Only the till's own write since: the owner's PIN login, waiting to be sent.
    expect(
      sqlite(b.db).prepare("SELECT table_name AS t, json_extract(data, '$.action') AS action FROM sync_queue").all(),
    ).toEqual([{ t: "audit_log", action: "auth.login" }]);
  });

  it("merges a day offline on two tills and the web: every sale, every stock movement, the later price", async () => {
    const sell = (till: Till, qty: number) =>
      till.call("salesCreate", {
        partyId: null,
        date: Date.now(),
        channel: "pos",
        items: [{ itemId: panadolId, qty, unitPrice: 35 }],
        payments: [{ accountId: owner.context.cashAccountId, amount: 35 * qty }],
      });
    const editItem = (till: Till | null, changes: Record<string, unknown>) => {
      const input = { name: "Panadol", salePrice: 35, purchasePrice: 25, ...changes };
      return till ? till.call("itemsUpdate", panadolId, input) : web("itemsUpdate", panadolId, input);
    };

    // Offline: each till sells and adds a customer; both change the price, C later; the web edits a phone.
    await sell(b, 3);
    await sell(c, 4);
    await b.call("partiesCreate", { name: "Bilal", type: "customer" });
    await c.call("partiesCreate", { name: "Chaudhry", type: "supplier" });
    await editItem(b, { salePrice: 40 });
    await new Promise((r) => setTimeout(r, 5));
    await editItem(c, { salePrice: 45 });
    const ali = (await web<{ id: string; name: string }[]>("partiesList")).find((p) => p.name === "Ali")!;
    await web("partiesUpdate", { partyId: ali.id, name: "Ali", phone: "0300 2222222" });

    // Back online, in any order; B syncs again to pick up what C sent after it.
    await b.sync();
    await c.sync();
    await b.sync();

    const server = await picture(web);
    expect(server.items).toEqual([{ name: "Panadol", salePrice: 4500, stock: 3 }]);
    expect(server.sales.map((s) => s.split(" ")[0])).toEqual(["B-000001", "C-000001"]);
    expect(server.parties.map((p) => p.name)).toEqual(["Ali", "Bilal", "Chaudhry"]);
    expect(server.parties.find((p) => p.name === "Ali")!.phone).toBe("0300 2222222");
    expect(await picture(b.call)).toEqual(server);
    expect(await picture(c.call)).toEqual(server);
    expect([outboxSize(b.db), outboxSize(c.db)]).toEqual([0, 0]);

    // The price clash is in everyone's activity log.
    const conflicts = (await web<{ action: string }[]>("auditList")).filter((e) => e.action === "sync.conflict");
    expect(conflicts.length).toBeGreaterThan(0);
    expect((await c.call<{ action: string }[]>("auditList")).filter((e) => e.action === "sync.conflict")).toHaveLength(
      conflicts.length,
    );
  });

  it("keeps an edit made on a till while it was pulling, and sends it next time", async () => {
    const ali = (await b.call<{ id: string; name: string }[]>("partiesList")).find((p) => p.name === "Ali")!;
    await web("partiesUpdate", { partyId: ali.id, name: "Ali Raza", phone: "0300 4444444" });
    // B changes the phone, and a pull arrives before B has sent it.
    await b.call("partiesUpdate", { partyId: ali.id, name: "Ali", phone: "0300 3333333" });
    for (let more = true; more;) more = (await pullOnce(b.db, b.send)).more;
    const local = (await b.call<{ id: string; name: string; phone: string }[]>("partiesList")).find((p) => p.id === ali.id)!;
    expect([local.name, local.phone]).toEqual(["Ali Raza", "0300 3333333"]);

    // B's edit is the later one, so it wins everywhere.
    await b.sync();
    await c.sync();
    const server = await picture(web);
    expect(server.parties.find((p) => p.name === "Ali Raza")).toMatchObject({ phone: "0300 3333333" });
    expect(await picture(b.call)).toEqual(server);
    expect(await picture(c.call)).toEqual(server);
  });

  it("applies a push once when its reply is lost and it is sent again", async () => {
    await b.call("partiesCreate", { name: "Dawood", type: "customer" });
    b.state.dropNextReply = true;
    await expect(pushOnce(b.db, b.send)).rejects.toThrow("Connection lost");
    expect(outboxSize(b.db)).toBeGreaterThan(0);
    await b.sync();
    await c.sync();
    const server = await picture(web);
    expect(server.parties.filter((p) => p.name === "Dawood")).toHaveLength(1);
    expect(await picture(c.call)).toEqual(server);
  });

  it("joins a third till after all this, from the snapshot plus the changes since", async () => {
    const d = await newTill("Counter 4");
    expect(d.code).toBe("D");
    expect(await picture(d.call)).toEqual(await picture(web));
    expect(sqlite(d.db).pragma("foreign_key_check")).toEqual([]);
  });

  describe("an offline shop goes online, then a till joins its Karachi branch (B5)", () => {
    /** The shop as it ran for months on one computer, never online: two branches, stock, sales, a customer. */
    async function offlineShop() {
      const db = await createTestDb();
      const { context, owner: shopOwner } = await completeOnboarding(db, {
        language: "en",
        businessName: "Crockery House",
        businessType: "general_store",
        owner: { name: "Nawais", pin: OWNER_PIN },
      });
      const device = await createDevice(db, { businessId: context.business.id });
      sqlite(db).prepare("INSERT INTO this_device (device_id) VALUES (?)").run(device.id);
      const service = createService(db, offline);
      const session: Session = { context: await getOnboardingStatus(db), user: null, device };
      const call = <T = any>(channel: ChannelName, ...args: unknown[]) =>
        service.call(channel, session, null, args) as Promise<T>;
      await call("usersVerifyPin", { userId: shopOwner.id, pin: OWNER_PIN });
      const karachi = await call<{ id: string }>("branchesCreate", { name: "Karachi", mainName: "Lahore" });
      const plate = await call<{ id: string }>("itemsCreate", {
        name: "Dinner plate",
        salePrice: 500,
        purchasePrice: 200,
        openingStock: 40,
      });
      await call("partiesCreate", { name: "Ali", type: "customer", openingBalance: 1500 });
      for (const qty of [2, 3])
        await call("salesCreate", {
          partyId: null,
          date: Date.now(),
          channel: "pos",
          items: [{ itemId: plate.id, qty, unitPrice: 500 }],
          payments: [{ accountId: session.context!.cashAccountId, amount: 500 * qty }],
        });
      return { db, call, device, ownerId: shopOwner.id, businessId: context.business.id, karachiId: karachi.id };
    }

    it("uploads the whole shop through a dropped connection, matches, and a new till joins Karachi with a code", async () => {
      const shop = await offlineShop();
      const login = { login: "0333-7654321", password: "crockery-pass" };
      const rows = goOnlineRows(shop.db, shop.device.id, shop.ownerId);
      expect(rows.map((r) => r.table)).toEqual(["businesses", "branches", "branches", "devices", "users"]);

      // Someone else's login can't be reused, and only the owner can take a shop online.
      const cashier = {
        ...rows.find((r) => r.table === "users")!,
        data: { ...rows.find((r) => r.table === "users")!.data, role: "cashier" },
      };
      await expect(
        http("/auth/go-online", { ...login, rows: rows.map((r) => (r.table === "users" ? cashier : r)) }),
      ).rejects.toThrow("Only the shop's owner can put it online.");
      await expect(http("/auth/go-online", { login: "0300-1234567", password: "whatever-pass", rows })).rejects.toThrow("409");

      const { deviceToken } = await http<{ deviceToken: string }>("/auth/go-online", { ...login, rows });
      const queued = startFirstUpload(shop.db);
      expect(waitingCount(shop.db)).toBe(queued);
      const { send, state } = transportFor(deviceToken);

      // The connection drops after the first batch; the shop sells meanwhile; the rest goes later.
      expect(await pushOnce(shop.db, send, { limit: 40 })).toBe(40);
      state.dropNextReply = true;
      await expect(pushOnce(shop.db, send, { limit: 40 })).rejects.toThrow("Connection lost");
      const plateId = (await shop.call<{ id: string }[]>("itemsList"))[0]!.id;
      await shop.call("salesCreate", {
        partyId: null,
        date: Date.now(),
        channel: "pos",
        items: [{ itemId: plateId, qty: 1, unitPrice: 500 }],
        payments: [{ accountId: (await getOnboardingStatus(shop.db))!.cashAccountId, amount: 500 }],
      });
      await syncNow(shop.db, send, { limit: 40 });
      expect(waitingCount(shop.db)).toBe(0);
      expect(await differencesOnline(shop.db, send)).toEqual([]);

      // The owner signs in on the web: the same shop.
      const signedIn = await http<{ deviceToken: string; sessionToken: string }>("/auth/sign-in", login);
      const ownerWeb = <T = any>(channel: ChannelName, ...args: unknown[]) =>
        http<{ result: T }>(
          `/api/${API_CHANNELS[channel]}`,
          { args },
          { authorization: `Bearer ${signedIn.deviceToken}`, "x-session-token": signedIn.sessionToken },
        ).then((r) => r.result);
      expect(await picture(ownerWeb)).toEqual(await picture(shop.call));
      expect((await picture(ownerWeb)).sales).toHaveLength(3);

      // The same shop can't go online twice.
      await expect(http("/auth/go-online", { login: "0333-1111111", password: "another-pass", rows })).rejects.toThrow(
        "This shop is already online",
      );

      // A code for Karachi: the new till downloads the shop and works at Karachi.
      const { code } = await http<{ code: string }>(
        "/auth/pairing-codes",
        { branchId: shop.karachiId, pin: OWNER_PIN },
        { authorization: `Bearer ${signedIn.deviceToken}`, "x-session-token": signedIn.sessionToken },
      );
      const paired = await http<{ deviceToken: string; device: { id: string; code: string } }>("/auth/pair", {
        code,
        deviceName: "Karachi counter",
      });
      const karachiDb = await createTestDb();
      await bootstrap(karachiDb, transportFor(paired.deviceToken).send, paired.device.id, 25);
      const status = (await getOnboardingStatus(karachiDb, paired.device.id))!;
      expect([status.branch.name, paired.device.code]).toEqual(["Karachi", "C"]);
      expect(await differencesOnline(karachiDb, transportFor(paired.deviceToken).send)).toEqual([]);
    });
  });
});
