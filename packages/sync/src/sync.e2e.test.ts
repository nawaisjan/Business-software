import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tmpdir, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import mysql from "mysql2/promise";
import { createTestDb } from "@business-suite/core/test-utils";
import { completeOnboarding, createDevice, getOnboardingStatus, type Db } from "@business-suite/core";
import * as schema from "@business-suite/db/schema";
import { API_CHANNELS, type ChannelName } from "@business-suite/api";
import { createService, type PlatformHandlers, type Session } from "@business-suite/api/service";
import {
  bootstrap,
  differencesOnline,
  goOnlineRows,
  pullOnce,
  pushOnce,
  startFirstUpload,
  startNewOutbox,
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

/**
 * A till's way to the server, with its device token. `dropNextReply` loses the next push's answer
 * (a dropped connection); `dropAt` refuses every call to one path (the internet is down).
 */
function transportFor(deviceToken: string) {
  const state: { dropNextReply: boolean; dropAt: string | null } = { dropNextReply: false, dropAt: null };
  const send: SyncTransport = async (url, body) => {
    if (url === state.dropAt) throw new Error("Internet dropped");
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

interface Paired {
  deviceToken: string;
  device: { id: string; code: string };
}

/** A device token for a new till of the shop. */
async function pair(name: string): Promise<Paired> {
  const { code } = await http<{ code: string }>(
    "/auth/pairing-codes",
    { pin: OWNER_PIN },
    { authorization: `Bearer ${owner.deviceToken}`, "x-session-token": owner.sessionToken },
  );
  return http<Paired>("/auth/pair", { code, deviceName: name });
}

/** A new till: paired and downloaded. */
async function newTill(name: string) {
  const paired = await pair(name);
  const db = await createTestDb();
  await bootstrap(db, transportFor(paired.deviceToken).send, paired.device.id, 7);
  return tillOn(db, paired);
}

/** A till at work on its database: the owner logged in with the PIN, and the desktop's own service. */
async function tillOn(db: Db, paired: Paired) {
  const { send, state } = transportFor(paired.deviceToken);
  const service = createService(db, offline);
  const session: Session = { context: await getOnboardingStatus(db), user: null, device: paired.device };
  await service.call("usersVerifyPin", session, null, [{ userId: owner.user.id, pin: OWNER_PIN }]);
  return {
    db,
    paired,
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

const backupsDir = fs.mkdtempSync(path.join(tmpdir(), "bs-sync-"));
/** A till's database saved to a backup file. */
function backUp(db: Db): string {
  const file = path.join(backupsDir, `${crypto.randomUUID()}.db`);
  sqlite(db).prepare("VACUUM INTO ?").run(file);
  return file;
}
/** A till's database, put back from a backup file. */
function openBackup(file: string): Db {
  const copy = new Database(file);
  copy.pragma("foreign_keys = ON");
  return drizzle(copy, { schema }) as unknown as Db;
}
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
      if (i > 800 || server.exitCode != null) throw new Error(`The server didn't start:\n${serverLog}`);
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
    fs.rmSync(backupsDir, { recursive: true, force: true });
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

  /** One item sold for cash on a till, or on the web. Returns the bill's number. */
  const sellOne = async (call: Till["call"], itemId = panadolId) =>
    (
      await call<{ invoiceNumber: string }>("salesCreate", {
        partyId: null,
        date: Date.now(),
        channel: "pos",
        items: [{ itemId, qty: 1, unitPrice: 10 }],
        payments: [{ accountId: owner.context.cashAccountId, amount: 10 }],
      })
    ).invoiceNumber;
  const setPrice = async (call: Till["call"], itemId: string, salePrice: number) => {
    await new Promise((r) => setTimeout(r, 5)); // never two edits in one millisecond
    const { name } = (await call<{ id: string; name: string }[]>("itemsList")).find((i) => i.id === itemId)!;
    await call("itemsUpdate", itemId, { name, salePrice, purchasePrice: 5 });
  };
  const newItem = (name: string) =>
    web<{ id: string }>("itemsCreate", { name, salePrice: 10, purchasePrice: 5, openingStock: 100 }).then((i) => i.id);

  /** Every copy holds exactly the same shop. */
  async function expectAllSame(...tills: Till[]) {
    const server = await picture(web);
    for (const till of tills) {
      expect(await picture(till.call)).toEqual(server);
      expect(await differencesOnline(till.db, till.send)).toEqual([]);
      expect(sqlite(till.db).pragma("foreign_key_check")).toEqual([]);
      expect(outboxSize(till.db)).toBe(0);
    }
    return server;
  }

  /** The books' balances (they must agree with the ledgers). */
  const books = async (call: Till["call"]) => {
    expect(await call("booksCheck")).toEqual([]);
    const rows = await call<{ name: string; balance: number }[]>("booksTrialBalance", Date.now() + 86_400_000);
    return Object.fromEntries(rows.filter((r) => r.balance).map((r) => [r.name, r.balance]));
  };

  it("finishes a new till's first download when the internet drops at its last step", async () => {
    const paired = await pair("Dropped");
    const db = await createTestDb();
    const { send, state } = transportFor(paired.deviceToken);
    state.dropAt = "/sync/pull";
    await expect(bootstrap(db, send, paired.device.id)).rejects.toThrow("Internet dropped");
    await expect(bootstrap(db, send, paired.device.id)).rejects.toThrow("Internet dropped");
    await sellOne(web);
    state.dropAt = null;
    await bootstrap(db, send, paired.device.id);
    await expectAllSame(await tillOn(db, paired).then(async (t) => (await t.sync(), t)));
    // Another device's download never lands on a computer that already has one.
    await expect(bootstrap(db, send, crypto.randomUUID())).rejects.toThrow("already set up");
  });

  it("undoes an entry once when it is deleted on two tills and the web while they are offline", async () => {
    const why = { reason: "mistake" as const };
    const cash = owner.context.cashAccountId;
    const now = Date.now();
    const [place] = await web<{ id: string; branchId: string }[]>("warehousesList");
    const shelf = await web<{ id: string }>("warehousesCreate", { name: "Back shelf", branchId: place!.branchId });
    const [cup, plate] = [await newItem("Cup"), await newItem("Plate")];
    const party = await web<{ id: string }>("partiesCreate", { name: "Deleted twice", type: "customer" });
    const lines = [cup, plate].map((itemId) => ({ itemId, qty: 2, unitPrice: 10 }));
    const bought = [cup, plate].map((itemId) => ({ itemId, qty: 4, unitCost: 5 }));
    await b.sync();
    const start = await picture(web);
    const booksAtStart = await books(web);

    const sale = await web<{ id: string }>("salesCreate", {
      partyId: party.id,
      date: now,
      channel: "invoice",
      items: lines,
      payments: [{ accountId: cash, amount: 15 }],
    });
    const purchase = await web<{ id: string }>("purchasesCreate", { partyId: null, date: now, items: bought, amountPaid: 40 });
    const saleReturn = await web<{ id: string }>("salesCreateReturn", {
      date: now,
      refundMethod: "cash",
      lines: [{ itemId: cup, qty: 1, unitRefund: 10, restock: true }],
    });
    const expense = await web<{ id: string }>("expensesCreate", { amount: 100, category: "Tea", accountId: cash, date: now });
    const payment = await web<{ id: string }>("partiesRecordPayment", {
      partyId: party.id,
      accountId: cash,
      direction: "in",
      amount: 5,
      discount: 1,
      date: now,
    });
    const money = await web<{ id: string }>("accountsRecordMoney", { kind: "owner_in", amount: 50, accountId: cash, date: now });
    const stock = await web<{ id: string }>("inventoryAdjustStock", {
      itemId: cup,
      warehouseId: place!.id,
      direction: "in",
      qty: 4,
      reason: "found",
      date: now,
    });
    const transfer = await web<{ id: string }>("transfersCreate", {
      fromWarehouseId: place!.id,
      toWarehouseId: shelf.id,
      date: now,
      lines: [cup, plate].map((itemId) => ({ itemId, qty: 3 })),
    });
    const tills = [b, c];
    for (const till of tills) await till.sync();

    for (const call of [b.call, c.call, web]) {
      await call("salesVoid", sale.id, why);
      await call("purchasesVoid", purchase.id, why);
      await call("returnsVoid", "sale", saleReturn.id, why);
      await call("expensesVoid", expense.id, why);
      await call("partiesDeletePayment", payment.id, why);
      await call("accountsVoidMoney", money.id, why);
      await call("stockAdjustmentVoid", stock.id, why);
      await call("transfersClose", { id: transfer.id, date: now, mode: "return", why });
    }
    // Brought back on the web: a till's own delete, arriving later, doesn't undo that.
    const again = { amount: 100, category: "Tea", accountId: cash, date: now, remadeFromId: expense.id };
    const remade = await web<{ id: string }>("expensesCreate", again);
    for (const till of [b, c, b]) await till.sync();

    await expectAllSame(b, c);
    for (const till of tills) {
      const count = (from: string) => (sqlite(till.db).prepare(`SELECT COUNT(*) AS n FROM ${from}`).get() as { n: number }).n;
      for (const table of ["stock_ledger", "ledger_events", "account_ledger"])
        expect(count(`(SELECT 1 FROM ${table} WHERE ref_type = 'reversal' GROUP BY ref_id HAVING COUNT(*) > 1)`), table).toBe(0);
      expect(
        count("(SELECT 1 FROM journal_entries WHERE reverses_id IS NOT NULL GROUP BY reverses_id HAVING COUNT(*) > 1)"),
      ).toBe(0);
      expect(count(`deletions WHERE ref_id = '${expense.id}' AND remade_as_id = '${remade.id}'`)).toBe(1);
      const places = await till.call<{ warehouseId: string; stock: number }[]>("itemsGetStockByWarehouse", cup);
      expect(places.find((w) => w.warehouseId === shelf.id)?.stock).toBe(0);
    }
    await web("expensesVoid", remade.id, why);
    expect(await picture(web)).toMatchObject({ items: start.items, parties: start.parties });
    expect(await books(web)).toEqual(booksAtStart);
    await b.sync();
    expect(await books(b.call)).toEqual(booksAtStart);
  });

  it("keeps one batch when two tills enter the same batch while offline (plans/research/batches-and-expiry.md)", async () => {
    // A till's own app: the server would ask every till to update first (these test tills never say their version).
    await b.call("settingsUpdateStock", { trackBatches: true });
    const brufen = await b.call<{ id: string }>("itemsCreate", {
      name: "Brufen 400",
      salePrice: 50,
      openingStock: 0,
      hasBatch: true,
    });
    await b.sync();
    await c.sync();
    const expiresOn = Date.UTC(2027, 7, 31);
    const buy = (call: Till["call"], batchNo: string) =>
      call("purchasesCreate", {
        partyId: null,
        date: Date.now(),
        items: [{ itemId: brufen.id, qty: 2, unitCost: 5, batch: { batchNo, expiresOn } }],
        amountPaid: 10,
      });
    await buy(b.call, "BR77");
    await buy(c.call, "br77");
    for (const till of [b, c, b]) await till.sync();

    for (const read of [b.call, c.call, web]) {
      const { batches, noBatchQty } = await read<{ batches: { batchNo: string; qty: number }[]; noBatchQty: number }>(
        "itemsBatches",
        { itemId: brufen.id },
      );
      expect(batches.map((x) => x.qty)).toEqual([4]);
      expect(noBatchQty).toBe(0);
    }
    await b.call("settingsUpdateStock", { trackBatches: false });
    await b.sync();
  });

  it("keeps a part quantity (1.5 kg) exact online and on the other till (plans/research/selling-in-parts.md)", async () => {
    const kg = await web<{ id: string }>("itemListsSave", { kind: "units", name: "Kg" });
    const sugar = (
      await web<{ id: string }>("itemsCreate", {
        name: "Sugar",
        salePrice: 10,
        purchasePrice: 5,
        openingStock: 100,
        unitId: kg.id,
      })
    ).id;
    await b.sync();
    await b.call("salesCreate", {
      partyId: null,
      date: Date.now(),
      channel: "invoice",
      items: [{ itemId: sugar, qty: 1.5, unitPrice: 10 }],
      payments: [{ accountId: owner.context.cashAccountId, amount: 15 }],
    });
    await b.sync();
    await c.sync();
    for (const read of [b.call, c.call, web]) {
      const items = await read<{ id: string; currentStock: number }[]>("itemsList");
      expect(items.find((i) => i.id === sugar)!.currentStock).toBe(98.5);
    }
    await expectAllSame(b, c);
  });

  describe("the same work done on two devices while they are offline", () => {
    const cash = () => owner.context.cashAccountId;
    const later = () => new Promise((r) => setTimeout(r, 5));
    const newParty = (name: string) => web<{ id: string }>("partiesCreate", { name, type: "customer" }).then((p) => p.id);
    const balanceOf = async (partyId: string) =>
      (await web<{ id: string; balance: number }[]>("partiesList")).find((p) => p.id === partyId)!.balance;
    const stockOf = async (itemId: string) =>
      (await web<{ id: string; currentStock: number }[]>("itemsList")).find((i) => i.id === itemId)!.currentStock;
    const cashNow = async () =>
      (await web<{ id: string; balance: number }[]>("accountsList")).find((a) => a.id === cash())!.balance;
    /** Everyone holds the same shop, and every copy's books agree with its ledgers. */
    const settled = async (...tills: Till[]) => {
      await expectAllSame(...tills);
      const server = await books(web);
      for (const till of tills) expect(await books(till.call)).toEqual(server);
      expect(((await admin.query(`SELECT * FROM \`${DATABASE}\`.sync_same_work`)) as any)[0]).toEqual([]);
    };
    const syncAll = async (...tills: Till[]) => {
      for (const till of tills) await till.sync();
    };

    describe("a bill edited on both", () => {
      type Bill = { id: string; invoiceNumber: string };
      let cup: string;
      let party: string;
      let moneyBefore: number;
      const saveBill = (call: Till["call"], qty: number, paid: number, replacesSaleId?: string) =>
        call<Bill>("salesCreate", {
          partyId: party,
          date: Date.now(),
          channel: "invoice",
          items: [{ itemId: cup, qty, unitPrice: 10 }],
          payments: paid ? [{ accountId: cash(), amount: paid }] : [],
          replacesSaleId,
        });
      const standing = async () =>
        (await web<{ rows: Bill[] }>("salesList", 0, Date.now() + 86_400_000)).rows
          .filter((r) => ids.includes(r.id))
          .map((r) => r.id);
      let ids: string[] = [];
      /** What a bill of `qty` with `paid` leaves behind: once, whatever was undone. */
      const expectOnly = async (bill: Bill, qty: number, paid: number) => {
        expect(await stockOf(cup)).toBe(100 - qty);
        expect(await balanceOf(party)).toBe((qty * 10 - paid) * 100);
        expect(await cashNow()).toBe(moneyBefore + paid * 100);
        expect(await standing()).toEqual([bill.id]);
      };
      let bill: Bill;
      beforeEach(async () => {
        cup = await newItem(`Cup ${crypto.randomUUID()}`);
        party = await newParty(`Edited twice ${crypto.randomUUID()}`);
        moneyBefore = await cashNow();
        bill = await saveBill(web, 1, 0);
        await syncAll(b, c);
      });

      it("keeps the later edit, whichever till comes back first", async () => {
        const first = await saveBill(b.call, 2, 5, bill.id);
        await later();
        const second = await saveBill(c.call, 3, 10, bill.id);
        ids = [bill.id, first.id, second.id];
        await syncAll(c, b, c);
        await expectOnly(second, 3, 10);
        await settled(b, c);
        // The other one is a deleted bill that says why; the first bill's history leads to the one that stands.
        const undone = await web<{ deleted: { reason: string; note: string } }>("salesGetDetail", first.id);
        expect(undone.deleted).toMatchObject({ reason: "duplicate", note: expect.stringContaining(second.invoiceNumber) });
        const history = await web<{ kind: string; saleId?: string }[]>("salesGetHistory", bill.id);
        expect(history.find((e) => e.kind === "edited")?.saleId).toBe(second.id);
      });

      it("follows an edit that was edited again, and a payment for the bill stays with the one that stands", async () => {
        // An older bill: money not meant for a bill would pay this one first.
        await web("salesCreate", {
          partyId: party,
          date: Date.now() - 86_400_000,
          channel: "invoice",
          items: [{ itemId: panadolId, qty: 1, unitPrice: 10 }],
        });
        await web("partiesRecordPayment", {
          partyId: party,
          accountId: cash(),
          direction: "in",
          amount: 4,
          date: Date.now(),
          links: [{ billId: bill.id, amount: 4 }],
        });
        await syncAll(b, c);
        const once = await saveBill(b.call, 2, 0, bill.id);
        const twice = await saveBill(b.call, 5, 0, once.id);
        await later();
        const other = await saveBill(web, 3, 0, bill.id);
        ids = [bill.id, once.id, twice.id, other.id];
        await syncAll(b, c);
        expect(await standing()).toEqual([other.id]);
        expect(await stockOf(cup)).toBe(97);
        expect(await balanceOf(party)).toBe(3600);
        const { rows } = await web<{ rows: { id: string; balance: number }[] }>("salesList", 0, Date.now() + 86_400_000);
        expect(rows.find((r) => r.id === other.id)).toMatchObject({ balance: 2600 });
        await settled(b, c);
      });

      it("keeps the one the customer has paid on since", async () => {
        const first = await saveBill(b.call, 2, 0, bill.id);
        await b.call("salesRecordPayment", { saleId: first.id, amount: 20, accountId: cash(), date: Date.now() });
        await later();
        const second = await saveBill(c.call, 3, 0, bill.id);
        ids = [bill.id, first.id, second.id];
        await syncAll(b, c, b);
        await expectOnly(first, 2, 20);
        await settled(b, c);
      });

      it("leaves an exchange credit used by the one that stays", async () => {
        const credit = await web<{ id: string }>("salesCreateReturn", {
          date: Date.now(),
          refundMethod: "exchange",
          lines: [{ itemId: cup, qty: 1, unitRefund: 10, restock: true }],
        });
        await syncAll(b, c);
        const edit = (qty: number) => ({
          partyId: party,
          date: Date.now(),
          channel: "invoice",
          items: [{ itemId: cup, qty, unitPrice: 10 }],
          exchangeReturnId: credit.id,
          replacesSaleId: bill.id,
        });
        const first = await b.call<Bill>("salesCreate", edit(2));
        await b.call("salesRecordPayment", { saleId: first.id, amount: 10, accountId: cash(), date: Date.now() });
        await later();
        const second = await c.call<Bill>("salesCreate", edit(3));
        ids = [bill.id, first.id, second.id];
        await syncAll(b, c, b);
        expect(await standing()).toEqual([first.id]);
        expect(await balanceOf(party)).toBe(0);
        const open = await web<{ id: string }[]>("salesOpenExchangeCredits");
        expect(open.map((o) => o.id)).not.toContain(credit.id);
        await settled(b, c);
      });

      it("keeps both and says so when neither can be undone", async () => {
        const made: Bill[] = [];
        for (const till of [b, c]) {
          const edited = await saveBill(till.call, 2, 0, bill.id);
          await till.call("salesRecordPayment", { saleId: edited.id, amount: 5, accountId: cash(), date: Date.now() });
          made.push(edited);
          await later();
        }
        ids = made.map((m) => m.id);
        await syncAll(b, c, b);
        expect((await standing()).sort()).toEqual([...ids].sort());
        const log = await web<{ action: string; summary: string }[]>("auditList");
        const said = log.find((e) => e.action === "sync.conflict" && made.every((m) => e.summary.includes(m.invoiceNumber)));
        expect(said?.summary).toContain("Please check");
        await settled(b, c);
      });

      it("waits for a till that is still sending, and never undoes half a bill", async () => {
        const first = await saveBill(b.call, 2, 5, bill.id);
        await later();
        const second = await saveBill(c.call, 3, 10, bill.id);
        ids = [bill.id, first.id, second.id];
        // B's internet drops after every entry until its new bill has arrived, but not all of it.
        const arrived = async () =>
          ((await admin.query(`SELECT COUNT(*) AS n FROM \`${DATABASE}\`.sales WHERE id = '${first.id}'`)) as any)[0][0].n > 0;
        while (!(await arrived())) await pushOnce(b.db, b.send, { limit: 1 });
        await c.sync();
        expect((await standing()).sort()).toEqual([first.id, second.id].sort());
        await syncAll(b, c);
        await expectOnly(second, 3, 10);
        await settled(b, c);
      });
    });

    it("counts a payment once when it is edited on both", async () => {
      const party = await newParty("Paid, edited twice");
      const before = await cashNow();
      const pay = { partyId: party, accountId: cash(), direction: "in" as const, date: Date.now() };
      const bill = { partyId: party, date: Date.now(), channel: "invoice", payments: [] };
      await web("salesCreate", { ...bill, items: [{ itemId: panadolId, qty: 1, unitPrice: 100 }] });
      const payment = await web<{ id: string }>("partiesRecordPayment", { ...pay, amount: 10 });
      await syncAll(b, c);
      const once = await b.call<{ id: string }>("partiesEditPayment", { ...pay, entryId: payment.id, amount: 20, discount: 1 });
      await b.call("partiesEditPayment", { ...pay, entryId: once.id, amount: 30, discount: 2 });
      await later();
      await c.call("partiesEditPayment", { ...pay, entryId: payment.id, amount: 40, discount: 3 });
      await syncAll(c, b, c);
      expect(await balanceOf(party)).toBe(10_000 - 4_000 - 300);
      expect(await cashNow()).toBe(before + 4_000);
      await settled(b, c);
    });

    it("counts a payment once when its month was closed before the tills came back", async () => {
      const party = await newParty("Closed month");
      const before = await cashNow();
      const old = { partyId: party, accountId: cash(), direction: "in" as const, date: Date.now() - 3 * 86_400_000 };
      const payment = await web<{ id: string }>("partiesRecordPayment", { ...old, amount: 10 });
      await syncAll(b, c);
      await b.call("partiesEditPayment", { ...old, entryId: payment.id, amount: 20 });
      await later();
      await c.call("partiesEditPayment", { ...old, entryId: payment.id, amount: 40 });
      const close = (closedThrough: number | null) =>
        web("settingsUpdateBooks", { accountantTools: true, closedThrough, reason: "Test" });
      await close(Date.now() - 86_400_000);
      await syncAll(b, c, b);
      await close(null);
      await syncAll(b, c);
      expect([await balanceOf(party), await cashNow()]).toEqual([-4_000, before + 4_000]);
      await settled(b, c);
    });

    describe("a cheque", () => {
      let party: string;
      let bank: string;
      let before: number;
      let cheque: string;
      const inBank = async () =>
        (await web<{ id: string; balance: number }[]>("accountsList")).find((a) => a.id === bank)!.balance;
      const status = async () =>
        (await web<{ id: string; status: string }[]>("chequesList")).find((q) => q.id === cheque)!.status;
      beforeEach(async () => {
        party = await newParty(`Cheque ${crypto.randomUUID()}`);
        bank = (await web<{ id: string }>("accountsCreate", { name: `Bank ${crypto.randomUUID().slice(0, 8)}`, type: "bank" }))
          .id;
        before = await cashNow();
        cheque = (
          await web<{ id: string }>("chequesRecord", {
            partyId: party,
            direction: "in",
            number: crypto.randomUUID().slice(0, 8),
            bank: "HBL",
            amount: 50,
            chequeDate: Date.now() - 86_400_000,
          })
        ).id;
        await syncAll(b, c);
      });

      it("clears once, into the account chosen last, and bounces once with one bank charge", async () => {
        await b.call("chequesClear", { chequeId: cheque, accountId: cash(), date: Date.now() });
        await later();
        await c.call("chequesClear", { chequeId: cheque, accountId: bank, date: Date.now() });
        await syncAll(c, b, c);
        expect([await balanceOf(party), await cashNow(), await inBank()]).toEqual([-5_000, before, 5_000]);
        await settled(b, c);

        for (const till of [b, c]) {
          await till.call("chequesBounce", { chequeId: cheque, charge: 3, date: Date.now() });
          await later();
        }
        await syncAll(b, c, b);
        expect([await status(), await balanceOf(party), await inBank()]).toEqual(["bounced", 300, 0]);
        await settled(b, c);

        // The bank may return it again: that charge is a new one.
        await web("chequesRedeposit", cheque);
        await web("chequesBounce", { chequeId: cheque, charge: 3, date: Date.now() });
        await syncAll(b, c);
        expect(await balanceOf(party)).toBe(600);
        await settled(b, c);
      });

      it("has no money left when it was cleared on one and then bounced on the other", async () => {
        await b.call("chequesClear", { chequeId: cheque, accountId: bank, date: Date.now() });
        await later();
        await c.call("chequesBounce", { chequeId: cheque, date: Date.now() });
        await syncAll(b, c, b);
        expect([await status(), await balanceOf(party), await inBank()]).toEqual(["bounced", 0, 0]);
        await settled(b, c);
      });
    });

    describe("a stock transfer", () => {
      let cup: string;
      let from: string;
      let to: string;
      let transfer: string;
      let start: Record<string, number>;
      const view = async () => {
        const t = await web<{ status: string; lines: Record<string, number>[] }>("transfersGet", transfer);
        const { received, broken, returned, lost, onTheWay } = t.lines[0]!;
        const places = await web<{ warehouseId: string; stock: number }[]>("itemsGetStockByWarehouse", cup);
        const at = (id: string) => places.find((p) => p.warehouseId === id)?.stock ?? 0;
        return { status: t.status, received, broken, returned, lost, onTheWay, from: at(from), to: at(to) };
      };
      const receive = (call: Till["call"], received: number, broken = 0) =>
        call("transfersReceive", { id: transfer, date: Date.now(), lines: [{ itemId: cup, received, broken }] });
      const close = (call: Till["call"], mode: "return" | "lost") =>
        call("transfersClose", {
          id: transfer,
          date: Date.now(),
          mode,
          why: mode === "return" ? { reason: "mistake" } : undefined,
        });
      beforeAll(async () => {
        const [main] = await web<{ id: string; branchId: string }[]>("warehousesList");
        from = main!.id;
        const branch = await web<{ id: string }>("branchesCreate", { name: "Multan", mainName: "Main" });
        to = (await web<{ id: string; branchId: string }[]>("warehousesList")).find((w) => w.branchId === branch.id)!.id;
      });
      beforeEach(async () => {
        cup = await newItem(`Moved ${crypto.randomUUID()}`);
        start = await books(web);
        const lines = [{ itemId: cup, qty: 10 }];
        const sent = { fromWarehouseId: from, toWarehouseId: to, date: Date.now(), lines };
        transfer = (await web<{ id: string }>("transfersCreate", sent)).id;
        await syncAll(b, c);
      });
      const nothing = { received: 0, broken: 0, returned: 0, lost: 0, onTheWay: 0 };

      it("arrives once when it is received on both", async () => {
        await receive(b.call, 10);
        await later();
        await receive(c.call, 8, 2);
        await syncAll(c, b, c);
        expect(await view()).toEqual({ ...nothing, status: "received", received: 8, broken: 2, from: 90, to: 8 });
        await settled(b, c);
      });

      it("isn't lost when it was received on the other", async () => {
        await receive(b.call, 10);
        await later();
        await close(c.call, "lost");
        await syncAll(b, c, b);
        expect(await view()).toEqual({ ...nothing, status: "received", received: 10, from: 90, to: 10 });
        expect(await books(web)).toEqual(start);
        await settled(b, c);
      });

      it("is lost once when it was written off on both", async () => {
        for (const till of [b, c]) await close(till.call, "lost");
        await syncAll(b, c, b);
        expect(await view()).toEqual({ ...nothing, status: "cancelled", lost: 10, from: 90, to: 0 });
        await settled(b, c);
      });

      it("follows the later one when it was received on one and sent back on the other", async () => {
        await receive(b.call, 10);
        await later();
        await close(c.call, "return");
        await syncAll(b, c, b);
        expect(await view()).toEqual({ ...nothing, status: "cancelled", returned: 10, from: 100, to: 0 });
        await settled(b, c);
      });

      it("comes back once when each till sent back a different rest", async () => {
        await receive(b.call, 4);
        await close(b.call, "return");
        await later();
        await close(c.call, "return");
        await syncAll(b, c, b);
        expect(await view()).toEqual({ ...nothing, status: "cancelled", returned: 10, from: 100, to: 0 });
        await settled(b, c);
      });

      it("is finished when each till received a half", async () => {
        await receive(b.call, 5);
        await receive(c.call, 5);
        await syncAll(b, c, b);
        expect(await view()).toEqual({ ...nothing, status: "received", received: 10, from: 90, to: 10 });
        await settled(b, c);
      });
    });
  });

  describe("a till restored from an older backup", () => {
    /** A till that made a backup with changes still to send, then worked on and sent everything. */
    async function tillWithOldBackup(name: string) {
      const soap = await newItem(`Soap of ${name}`);
      const till = await newTill(name);
      expect(await sellOne(till.call, soap)).toBe(`${till.code}-000001`);
      await till.sync();
      await setPrice(till.call, soap, 11);
      const file = backUp(till.db);
      await till.sync();
      await setPrice(till.call, soap, 12);
      await sellOne(till.call, soap);
      await sellOne(till.call, soap);
      await till.sync();
      return { till, soap, file };
    }
    const priceOf = async (call: Till["call"], id: string) =>
      (await call<{ id: string; salePrice: number }[]>("itemsList")).find((i) => i.id === id)!.salePrice;

    it("sends what it sells after the restore, gets back what it had sent, and undoes nothing", async () => {
      const { till, soap, file } = await tillWithOldBackup("Restored");
      const db = openBackup(file);
      startNewOutbox(db);
      const restored = await tillOn(db, till.paired);
      // Sold before the internet is back: the number was already used by a bill the backup didn't have.
      expect(await sellOne(restored.call, soap)).toBe(`${till.code}-000002`);
      await restored.call("partiesCreate", { name: "After restore", type: "customer" });
      await restored.sync();
      await b.sync();

      const server = await expectAllSame(restored, b);
      expect(server.sales.map((s) => s.split(" ")[0]).filter((n) => n!.startsWith(`${till.code}-`))).toEqual(
        ["000001", "000002", "000002-2", "000003"].map((n) => `${till.code}-${n}`),
      );
      expect(server.parties.map((p) => p.name)).toContain("After restore");
      expect(await priceOf(web, soap)).toBe(1200);
      expect(await sellOne(restored.call, soap)).toBe(`${till.code}-000004`);
      await restored.sync();
    });

    it("loses nothing when the old file was copied back by hand", async () => {
      const { till, soap, file } = await tillWithOldBackup("Copied");
      const restored = await tillOn(openBackup(file), till.paired);
      await sellOne(restored.call, soap);
      await restored.sync();
      await restored.sync();
      const server = await expectAllSame(restored);
      expect(server.sales.filter((s) => s.startsWith(`${till.code}-`))).toHaveLength(4);
    });

    it("comes back online on a new computer with the owner's login", async () => {
      const { till, soap, file } = await tillWithOldBackup("New PC");
      const db = openBackup(file);
      startNewOutbox(db);
      const rows = goOnlineRows(db, till.paired.device.id, owner.user.id);
      await expect(http("/auth/go-online", { login: "0300-1234567", password: "wrong-pass", rows })).rejects.toThrow("401");
      const { deviceToken } = await http<{ deviceToken: string }>("/auth/go-online", {
        login: "0300-1234567",
        password: "secret-pass",
        rows,
      });
      startFirstUpload(db);
      const restored = await tillOn(db, { ...till.paired, deviceToken });
      await sellOne(restored.call, soap);
      await restored.sync();
      const server = await expectAllSame(restored);
      expect(server.sales.filter((s) => s.startsWith(`${till.code}-`))).toHaveLength(4);
      expect(await priceOf(web, soap)).toBe(1200);
    });
  });

  describe("the server restored from an older backup", () => {
    const COPY = `${DATABASE}_backup`;
    const tablesOf = async () =>
      (
        (await admin.query(`SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${DATABASE}'`)) as any
      )[0].map((r: { t: string }) => r.t) as string[];
    async function backUpServer() {
      await admin.query(`DROP DATABASE IF EXISTS \`${COPY}\``);
      await admin.query(`CREATE DATABASE \`${COPY}\``);
      for (const t of await tablesOf())
        await admin.query(`CREATE TABLE \`${COPY}\`.\`${t}\` AS SELECT * FROM \`${DATABASE}\`.\`${t}\``);
    }
    async function restoreServer() {
      await admin.query("SET FOREIGN_KEY_CHECKS = 0, @bs_maintenance = 1");
      const tables = await tablesOf();
      const put = async (t: string) => {
        await admin.query(`DELETE FROM \`${DATABASE}\`.\`${t}\``);
        await admin.query(`INSERT INTO \`${DATABASE}\`.\`${t}\` SELECT * FROM \`${COPY}\`.\`${t}\``);
      };
      // Last, what the triggers write while the other tables fill.
      const log = ["sync_changes", "sync_counters", "stock_totals"];
      for (const t of [...tables.filter((t) => !log.includes(t)), ...log]) await put(t);
      await admin.query("SET FOREIGN_KEY_CHECKS = 1, @bs_maintenance = NULL");
    }
    afterAll(() => admin?.query(`DROP DATABASE IF EXISTS \`${COPY}\``));

    it("is noticed by a till even when a new change has the same number and row as the last one it had", async () => {
      const soap = await newItem("Same number soap");
      const priceTo = (price: number) =>
        admin.query(
          `UPDATE \`${DATABASE}\`.items SET sale_price = ?, version = version + 1, updated_at = ? WHERE id = '${soap}'`,
          [price, Date.now()],
        );
      const priceOn = async (till: Till) =>
        (await till.call<{ id: string; salePrice: number }[]>("itemsList")).find((i) => i.id === soap)!.salePrice;
      for (const till of [b, c, b, c]) await till.sync();
      await backUpServer();
      await priceTo(2000);
      await b.sync();
      await restoreServer();
      await priceTo(3000); // the same change number and row as the lost one
      for (const till of [b, c, b]) await till.sync();
      expect([await priceOn(b), await priceOn(c)]).toEqual([3000, 3000]);
      await expectAllSame(b, c);
      // Noticed once: the shop isn't sent again at every sync.
      expect(await b.sync()).toEqual({ pushed: 0, pulled: 0 });
    });

    it("gets everything back from the tills, and keeps what was done since", { timeout: 120_000 }, async () => {
      const soap = await newItem("Server soap");
      const [f, g, stale] = [b, await newTill("G"), c];
      for (const till of [f, stale]) await till.sync();
      await backUpServer();

      // Lost from the server: bills of two tills and the web, a new customer, two price changes.
      await sellOne(f.call, soap);
      const lostWebBill = await sellOne(web, soap);
      await setPrice(web, soap, 20);
      await f.sync();
      await setPrice(f.call, soap, 30);
      await g.call("partiesCreate", { name: "Only on tills", type: "customer" });
      await sellOne(g.call, soap);
      for (const till of [f, g, f]) await till.sync();
      const before = await picture(web);
      await restoreServer();
      expect((await picture(web)).sales.length).toBe(before.sales.length - 3);

      // Since: the web reuses the lost bill's number, and a till goes on selling the customer only it knows.
      expect(await sellOne(web, soap)).toBe(lostWebBill);
      const only = (await g.call<{ id: string; name: string }[]>("partiesList")).find((p) => p.name === "Only on tills")!;
      await g.call("partiesUpdate", { partyId: only.id, name: "Only on tills", phone: "0300 5555555" });

      // G's internet drops while it is sending the shop again; a till with an old price comes last.
      g.state.dropNextReply = true;
      await expect(g.sync()).rejects.toThrow("Connection lost");
      g.state.dropAt = "/sync/snapshot";
      await expect(g.sync()).rejects.toThrow("Internet dropped");
      g.state.dropAt = null;
      for (const till of [g, stale, f, g, stale, f]) await till.sync();

      const server = await expectAllSame(f, g, stale);
      expect(server.sales).toHaveLength(before.sales.length + 1);
      expect(server.sales.map((s) => s.split(" ")[0])).toEqual(expect.arrayContaining([lostWebBill, `${lostWebBill}-2`]));
      expect(server.items.find((i) => i.name === "Server soap")).toMatchObject({ salePrice: 3000, stock: 96 });
      expect(server.parties.find((p) => p.name === "Only on tills")!.phone).toBe("0300 5555555");
      // The web's next bill takes a new number.
      const next = await sellOne(web, soap);
      expect(server.sales.map((s) => s.split(" ")[0])).not.toContain(next);
    });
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
      const beforeOnline = backUp(shop.db);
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

      expect(waitingCount(shop.db)).toBe(0); // nothing kept to send while it worked alone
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

      // Its database put back from a backup made before it went online, by hand: it sells, and all of it still arrives.
      const old = openBackup(beforeOnline);
      startNewOutbox(old);
      expect(waitingCount(old)).toBe(0);
      const service = createService(old, offline);
      const session: Session = { context: await getOnboardingStatus(old), user: null, device: shop.device };
      await service.call("usersVerifyPin", session, null, [{ userId: shop.ownerId, pin: OWNER_PIN }]);
      await service.call("partiesCreate", session, null, [{ name: "After the backup", type: "customer" }]);
      await syncNow(old, send, { limit: 40 });
      expect(waitingCount(old)).toBe(0);
      expect(await differencesOnline(old, send)).toEqual([]);
      expect((await picture(ownerWeb)).parties.map((p) => p.name)).toContain("After the backup");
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

  describe("a till offline for a month", () => {
    const DAY = 86_400_000;
    /** About 100 bills a day: a busy counter. */
    const BILLS = 3000;

    it(
      "sends every bill once when it is back, through a dropped connection, while it keeps selling",
      { timeout: 900_000 },
      async () => {
        const cash = owner.context.cashAccountId;
        // A new minute, so the calls of the tests before don't count against the server's limits.
        await new Promise((r) => setTimeout(r, 61_000));
        const away = await newTill("A month away");
        const online = await newTill("Stays online");
        const soap = (
          await web<{ id: string }>("itemsCreate", { name: "Month soap", salePrice: 50, purchasePrice: 30, openingStock: 9000 })
        ).id;
        const customer = (await web<{ id: string }>("partiesCreate", { name: "Month customer", type: "customer" })).id;
        await syncNow(away.db, away.send);
        await syncNow(online.db, online.send);
        await syncNow(away.db, away.send);
        const salesOf = async (code: string) =>
          (
            (await admin.query(`SELECT invoice_number AS n FROM \`${DATABASE}\`.sales WHERE invoice_number LIKE ?`, [
              `${code}-%`,
            ])) as any
          )[0]
            .map((r: { n: string }) => r.n)
            .sort() as string[];

        const before = new Set(await salesOf(away.code));
        // A month with no internet: cash bills, khata bills, payments in, a new item and a price change.
        const start = Date.now() - 30 * DAY;
        let sold = 0;
        let owed = 0;
        const sell = (call: Till["call"], date: number, onKhata: boolean, itemId = soap, qty = 1 + (sold % 3)) => {
          if (itemId === soap) sold += qty;
          if (onKhata) owed += 50 * qty * 100;
          return call("salesCreate", {
            partyId: onKhata ? customer : null,
            date,
            channel: onKhata ? "invoice" : "pos",
            items: [{ itemId, qty, unitPrice: 50 }],
            payments: onKhata ? [] : [{ accountId: cash, amount: 50 * qty }],
          });
        };
        for (let i = 0; i < BILLS; i++) {
          const date = start + Math.floor((i * 30 * DAY) / BILLS);
          await sell(away.call, date, i % 3 === 0);
          if (i % 100 === 99) {
            await away.call("partiesRecordPayment", { partyId: customer, accountId: cash, direction: "in", amount: 500, date });
            owed -= 500 * 100;
          }
        }
        const brush = (
          await away.call<{ id: string }>("itemsCreate", {
            name: "Month brush",
            salePrice: 80,
            purchasePrice: 50,
            openingStock: 4,
          })
        ).id;
        await sell(away.call, Date.now(), false, brush, 1);
        await away.call("itemsUpdate", soap, { name: "Month soap", salePrice: 55, purchasePrice: 30 });
        // Meanwhile the shop works online: the web and the other till sell, the owner sets a later price.
        for (let i = 0; i < 20; i++) await sell(i % 2 ? online.call : web, Date.now(), false);
        await online.sync();
        await new Promise((r) => setTimeout(r, 5));
        await web("itemsUpdate", soap, { name: "Month soap", salePrice: 60, purchasePrice: 30 });
        const waiting = outboxSize(away.db);
        expect(waiting).toBeGreaterThan(BILLS * 5);

        // Back online, and the internet drops again after a few batches: what went up stays, nothing twice.
        let pushes = 0;
        const flaky: typeof away.send = (url, body) => {
          if (url === "/sync/push" && ++pushes === 4) return Promise.reject(new Error("Internet dropped"));
          return away.send(url, body);
        };
        await expect(syncNow(away.db, flaky)).rejects.toThrow("Internet dropped");
        const halfway = await salesOf(away.code);
        expect(halfway.length).toBeGreaterThan(before.size);
        expect(halfway.length).toBeLessThan(before.size + BILLS);
        expect(outboxSize(away.db)).toBeLessThan(waiting);

        // It sends the rest while the cashier keeps selling.
        let calls = pushes;
        const counted: typeof away.send = (url, body) => {
          calls++;
          return away.send(url, body);
        };
        const sending = syncNow(away.db, counted);
        for (let i = 0; i < 20; i++) {
          await sell(away.call, Date.now(), i % 4 === 0);
          await new Promise((r) => setImmediate(r));
        }
        await sending;
        // With the app's own batch sizes, far below the server's limit of 600 calls a minute.
        await syncNow(away.db, counted);
        await syncNow(online.db, online.send);
        await syncNow(away.db, counted);
        expect(calls).toBeLessThan(200);

        // Every bill of the month is online exactly once, numbered without a gap.
        const month = (await salesOf(away.code)).filter((n) => !before.has(n));
        const order = month.map((n) => Number(n.slice(away.code.length + 1)));
        expect(month).toHaveLength(BILLS + 1 + 20);
        expect(order.at(-1)! - order[0]! + 1).toBe(month.length);
        // The same shop everywhere: stock, khata, cash, books; the owner's price is the later one.
        await expectAllSame(away, online);
        const server = await books(web);
        expect(await books(away.call)).toEqual(server);
        expect(await books(online.call)).toEqual(server);
        const items = await web<{ id: string; salePrice: number; currentStock: number }[]>("itemsList");
        expect(items.find((i) => i.id === soap)).toMatchObject({ salePrice: 6000, currentStock: 9000 - sold });
        expect(items.find((i) => i.id === brush)).toMatchObject({ currentStock: 3 });
        const parties = await web<{ id: string; balance: number }[]>("partiesList");
        expect(parties.find((p) => p.id === customer)!.balance).toBe(owed);
      },
    );
  });
});
