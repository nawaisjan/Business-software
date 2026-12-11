import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { accounts, branches, businesses, devices, items, parties, shifts, users, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { readFileSync } from "node:fs";
import { insertRow, isMysql } from "../lib/db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { getBusinessContext, type AppContext } from "../onboarding/get-onboarding-status";
import { createDevice } from "../devices/create-device";
import { setDeviceBranch } from "../devices/set-device-branch";
import { createUser } from "../users/create-user";
import { updateUser } from "../users/update-user";
import { verifyUserPin } from "../users/verify-user-pin";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { transferMoney } from "../accounts/transfer-money";
import { createAccount } from "../accounts/create-account";
import { listWarehouses } from "../warehouses/list-warehouses";
import { getStockLevel } from "../inventory/get-stock-level";
import {
  listBranches,
  createBranch,
  updateBranch,
  closeBranch,
  createWarehouse,
  updateWarehouse,
  closeWarehouse,
} from "./branches";

describe("branches (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let main: AppContext;
  let ownerId: string;
  let itemId: string;
  let customerId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const done = await completeOnboarding(db, {
      language: "en",
      businessName: "Crockery House",
      businessType: "general_store",
      owner: { name: "Nawais", pin: "1234" },
    });
    main = done.context;
    ownerId = done.owner.id;
    itemId = (await insertRow(db, items, { businessId: main.business.id, name: "Dinner set", salePrice: 1_800_000 })).id;
    customerId = (await insertRow(db, parties, { businessId: main.business.id, name: "Hotel One", type: "customer" })).id;
    supplierId = (await insertRow(db, parties, { businessId: main.business.id, name: "Importer", type: "supplier" })).id;
  });

  const biz = () => main.business.id;
  const karachi = () => createBranch(db, biz(), { name: "Karachi", address: "Tariq Road", phone: "021-1234567" });
  const stockIn = (warehouseId: string, qty: number) =>
    adjustItemStock(db, { businessId: biz() }, { itemId, warehouseId, direction: "in", qty, reason: "found", date: Date.now() });
  const contextOf = async (deviceId: string) => (await getBusinessContext(db, biz(), deviceId))!;
  const sale = (ctx: AppContext, accountId: string) =>
    createSale(
      db,
      { businessId: biz(), branchId: ctx.branchId, warehouseId: ctx.warehouseId },
      {
        partyId: null,
        date: Date.now(),
        channel: "pos",
        items: [{ itemId, qty: 1, unitPrice: 18000 }],
        payments: [{ accountId, amount: 18000 }],
      },
    );

  it("a new shop has one main branch with its shop and cash drawer; new tills join it", async () => {
    expect(main).toMatchObject({ branchCount: 1, branch: { name: "Main Branch" } });
    const [branch] = await listBranches(db, biz());
    expect(branch).toMatchObject({ isMain: true, places: [{ name: "Shop", kind: "shop" }], cashAccountId: main.cashAccountId });
    const till = await createDevice(db, { businessId: biz() });
    expect(till.branchId).toBe(main.branchId);
    expect(await contextOf(till.id)).toMatchObject({
      branchId: main.branchId,
      warehouseId: main.warehouseId,
      cashAccountId: main.cashAccountId,
    });
  });

  it("adding a branch gives it a shop and its own cash drawer; names are unique", async () => {
    const k = await karachi();
    const list = await listBranches(db, biz());
    const kb = list.find((b) => b.id === k.id)!;
    expect(kb).toMatchObject({
      isMain: false,
      address: "Tariq Road",
      phone: "021-1234567",
      places: [{ name: "Shop", kind: "shop" }],
    });
    const drawer = (await db.select().from(accounts).where(eq(accounts.id, kb.cashAccountId!)))[0]!;
    expect(drawer).toMatchObject({ name: "Cash – Karachi", type: "cash", branchId: k.id });
    await expect(createBranch(db, biz(), { name: " karachi " })).rejects.toThrow("There is already a branch called karachi.");
    await expect(createBranch(db, biz(), { name: "" })).rejects.toThrow("Enter the branch's name");
  });

  it("adding the second branch can name the first one in the same step, all or nothing", async () => {
    const names = async () => (await listBranches(db, biz())).map((b) => b.name);
    // Refused (the new name clashes with the renamed first branch): the first keeps its name.
    await expect(createBranch(db, biz(), { name: "Lahore", mainName: "Lahore" })).rejects.toThrow(
      "There is already a branch called Lahore.",
    );
    expect(await names()).toEqual(["Main Branch"]);
    await createBranch(db, biz(), { name: "Karachi", mainName: " Lahore " });
    expect(await names()).toEqual(["Lahore", "Karachi"]);
  });

  it("going to two branches places cashiers and stock keepers at the main branch; owners stay business-wide", async () => {
    const cashier = await createUser(db, { businessId: biz() }, { name: "Bilal", role: "cashier", pin: "1111" });
    const keeper = await createUser(db, { businessId: biz() }, { name: "Asif", role: "stock_keeper", pin: "2222" });
    const admin = await createUser(db, { businessId: biz() }, { name: "Sara", role: "admin", pin: "3333" });
    expect(cashier.branchId).toBeNull();
    await karachi();
    const branchOf = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]!.branchId;
    expect(await branchOf(cashier.id)).toBe(main.branchId);
    expect(await branchOf(keeper.id)).toBe(main.branchId);
    expect(await branchOf(admin.id)).toBeNull();
    expect(await branchOf(ownerId)).toBeNull();
  });

  it("a till works for its own branch: shop, cash drawer and the branch shown on its bills", async () => {
    const k = await karachi();
    const till = await createDevice(db, { businessId: biz(), branchId: k.id });
    const ctx = await contextOf(till.id);
    const kb = (await listBranches(db, biz())).find((b) => b.id === k.id)!;
    expect(ctx).toMatchObject({
      branchCount: 2,
      branchId: k.id,
      warehouseId: kb.places[0]!.id,
      cashAccountId: kb.cashAccountId,
      branch: { name: "Karachi", address: "Tariq Road", phone: "021-1234567" },
    });
    // The sale is Karachi's: its branch, its stock, its cash drawer.
    const s = await sale(ctx, ctx.cashAccountId);
    expect(s.branchId).toBe(k.id);
    expect(await getStockLevel(db, { businessId: biz(), itemId, warehouseId: ctx.warehouseId })).toBe(-1);
    expect(await getStockLevel(db, { businessId: biz(), itemId, warehouseId: main.warehouseId })).toBe(0);
    // An unknown device, or none, works at the main branch.
    expect((await getBusinessContext(db, biz(), "nope"))!.branchId).toBe(main.branchId);
  });

  it("moving a till: refused mid-shift and to a closed branch; then it sells for the new branch", async () => {
    const k = await karachi();
    const till = await createDevice(db, { businessId: biz() });
    const shift = await insertRow(db, shifts, {
      businessId: biz(),
      deviceCode: till.code,
      cashAccountId: main.cashAccountId,
      openedAt: Date.now(),
      openingCounted: 0,
      openingExpected: 0,
    });
    await expect(setDeviceBranch(db, biz(), { deviceId: till.id, branchId: k.id })).rejects.toThrow(
      `${till.name} has an open shift. Close the shift before moving it to Karachi.`,
    );
    await db.update(shifts).set({ closedAt: Date.now() }).where(eq(shifts.id, shift.id));
    await setDeviceBranch(db, biz(), { deviceId: till.id, branchId: k.id });
    expect((await contextOf(till.id)).branchId).toBe(k.id);

    const lahoreTill = await createDevice(db, { businessId: biz() });
    await closeBranch(db, biz(), { id: k.id, closed: false }); // already open: nothing happens
    await expect(setDeviceBranch(db, biz(), { deviceId: lahoreTill.id, branchId: "nope" })).rejects.toThrow(
      "That branch doesn't exist.",
    );
    await expect(setDeviceBranch(db, "another-shop", { deviceId: lahoreTill.id, branchId: k.id })).rejects.toThrow(
      "That till doesn't exist.",
    );
  });

  it("godowns belong to a branch: unique names per branch, closed only when empty, never the shop", async () => {
    const k = await karachi();
    const g1 = await createWarehouse(db, biz(), { name: "Godown 1", branchId: main.branchId });
    await createWarehouse(db, biz(), { name: "Godown 1", branchId: k.id }); // same name at another branch is fine
    await expect(createWarehouse(db, biz(), { name: "godown 1", branchId: main.branchId })).rejects.toThrow(
      "This branch already has a place called godown 1.",
    );
    expect((await listWarehouses(db, { businessId: biz(), branchId: main.branchId })).map((w) => [w.name, w.kind])).toEqual([
      ["Shop", "shop"],
      ["Godown 1", "godown"],
    ]);
    await updateWarehouse(db, biz(), { id: g1.id, name: "Rear godown", address: "Street 4" });

    await stockIn(g1.id, 5);
    await expect(closeWarehouse(db, biz(), { id: g1.id, closed: true })).rejects.toThrow(
      "Rear godown still has stock. Move it out first.",
    );
    await expect(closeWarehouse(db, biz(), { id: main.warehouseId, closed: true })).rejects.toThrow("Close the branch instead");
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId, warehouseId: g1.id, direction: "out", qty: 5, reason: "damaged", date: Date.now() },
    );
    await closeWarehouse(db, biz(), { id: g1.id, closed: true });
    expect((await listWarehouses(db, { businessId: biz(), branchId: main.branchId })).map((w) => w.name)).toEqual(["Shop"]);
    // A closed godown, or another branch's, can't take a bill's stock.
    const buy = (warehouseId: string) =>
      createPurchase(
        db,
        { businessId: biz(), branchId: main.branchId, warehouseId: main.warehouseId },
        { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 1, unitCost: 100 }], warehouseId },
      );
    await expect(buy(g1.id)).rejects.toThrow("Rear godown is closed.");
    const karachiShop = (await listWarehouses(db, { businessId: biz(), branchId: k.id }))[0]!.id;
    await expect(buy(karachiShop)).rejects.toThrow("Shop belongs to another branch.");
    await closeWarehouse(db, biz(), { id: g1.id, closed: false });
    await expect(createWarehouse(db, biz(), { name: "X", branchId: "nope" })).rejects.toThrow("That branch doesn't exist.");
  });

  it("closing a branch needs it empty: no tills, staff, stock or cash; reopening brings back its shop and drawer", async () => {
    await expect(closeBranch(db, biz(), { id: main.branchId, closed: true })).rejects.toThrow("This is your only branch");
    const k = await karachi();
    const till = await createDevice(db, { businessId: biz(), branchId: k.id });
    await expect(closeBranch(db, biz(), { id: k.id, closed: true })).rejects.toThrow(
      `Move Karachi's tills (${till.code}) to another branch first.`,
    );
    await setDeviceBranch(db, biz(), { deviceId: till.id, branchId: main.branchId });

    const bilal = await createUser(db, { businessId: biz() }, { name: "Bilal", role: "cashier", pin: "1111", branchId: k.id });
    await expect(closeBranch(db, biz(), { id: k.id, closed: true })).rejects.toThrow(
      "Move or switch off Karachi's staff first (Bilal).",
    );
    await updateUser(
      db,
      { businessId: biz(), actorId: ownerId },
      { id: bilal.id, name: "Bilal", role: "cashier", branchId: main.branchId, active: true },
    );

    const ctx = await contextOf(till.id);
    const kb = (await listBranches(db, biz())).find((b) => b.id === k.id)!;
    await stockIn(kb.places[0]!.id, 2);
    await expect(closeBranch(db, biz(), { id: k.id, closed: true })).rejects.toThrow("Karachi still has stock.");
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId, warehouseId: kb.places[0]!.id, direction: "out", qty: 2, reason: "damaged", date: Date.now() },
    );

    await transferMoney(
      db,
      { businessId: biz() },
      { fromAccountId: ctx.cashAccountId, toAccountId: kb.cashAccountId!, amount: 500, date: Date.now() },
    );
    await expect(closeBranch(db, biz(), { id: k.id, closed: true })).rejects.toThrow(
      "Cash – Karachi still has Rs 500.00. Move the money out first.",
    );
    await transferMoney(
      db,
      { businessId: biz() },
      { fromAccountId: kb.cashAccountId!, toAccountId: ctx.cashAccountId, amount: 500, date: Date.now() },
    );

    await closeBranch(db, biz(), { id: k.id, closed: true });
    const closed = (await listBranches(db, biz())).find((b) => b.id === k.id)!;
    expect(closed.archivedAt).not.toBeNull();
    expect(closed.places.every((p) => p.archivedAt != null)).toBe(true);
    expect((await getBusinessContext(db, biz()))!.branchCount).toBe(1);
    await expect(createDevice(db, { businessId: biz(), branchId: k.id })).rejects.toThrow(
      "That branch is closed or doesn't exist.",
    );
    await expect(
      createUser(db, { businessId: biz() }, { name: "Z", role: "cashier", pin: "1111", branchId: k.id }),
    ).rejects.toThrow("Karachi is closed. Reopen it first.");

    await closeBranch(db, biz(), { id: k.id, closed: false });
    const reopened = (await listBranches(db, biz())).find((b) => b.id === k.id)!;
    expect(reopened).toMatchObject({
      archivedAt: null,
      places: [{ kind: "shop", archivedAt: null }],
      cashAccountId: kb.cashAccountId,
    });
  });

  it("renaming a branch renames its cash drawer (unless the owner named it)", async () => {
    const k = await karachi();
    await updateBranch(db, biz(), { id: k.id, name: "Karachi – Tariq Road" });
    const kb = (await listBranches(db, biz())).find((b) => b.id === k.id)!;
    expect((await db.select().from(accounts).where(eq(accounts.id, kb.cashAccountId!)))[0]!.name).toBe(
      "Cash – Karachi – Tariq Road",
    );
    await expect(updateBranch(db, biz(), { id: k.id, name: "main branch" })).rejects.toThrow(
      "There is already a branch called main branch.",
    );
  });

  it("staff and branches: cashiers need a branch once there are two; owners never have one; edits keep an owner", async () => {
    const k = await karachi();
    await expect(createUser(db, { businessId: biz() }, { name: "Bilal", role: "cashier", pin: "1111" })).rejects.toThrow(
      "Choose the branch this person works at.",
    );
    await expect(
      createUser(db, { businessId: biz() }, { name: "Boss", role: "owner", pin: "1111", branchId: k.id }),
    ).rejects.toThrow("An owner works across all branches.");
    const bilal = await createUser(db, { businessId: biz() }, { name: "Bilal", role: "cashier", pin: "1111", branchId: k.id });
    const manager = await createUser(db, { businessId: biz() }, { name: "Sara", role: "admin", pin: "3333", branchId: k.id });
    expect(manager.branchId).toBe(k.id); // an admin with a branch is its Branch Manager

    const edit = (id: string, patch: object) =>
      updateUser(
        db,
        { businessId: biz(), actorId: ownerId },
        { id, name: "X", role: "cashier", branchId: k.id, active: true, ...patch },
      );
    await expect(edit(ownerId, { role: "admin", branchId: null })).rejects.toThrow("You can't change your own role.");
    await expect(edit(ownerId, { role: "owner", branchId: null, active: false })).rejects.toThrow(
      "You can't switch off your own login.",
    );
    await expect(
      updateUser(
        db,
        { businessId: biz(), actorId: manager.id },
        { id: ownerId, name: "Nawais", role: "admin", branchId: null, active: true },
      ),
    ).rejects.toThrow("The business needs at least one owner.");
    await expect(edit(bilal.id, { branchId: null })).rejects.toThrow("Choose the branch this person works at.");

    // Bilal leaves: switched off, history kept, PIN no longer works.
    const off = await edit(bilal.id, { name: "Bilal", active: false });
    expect(off.archivedAt).not.toBeNull();
    expect(await verifyUserPin(db, { userId: bilal.id, pin: "1111" })).toBeNull();
    // Back again (rehired), now at the main branch.
    const back = await edit(bilal.id, { name: "Bilal", branchId: main.branchId, active: true });
    expect(back).toMatchObject({ archivedAt: null, branchId: main.branchId });
    expect(await verifyUserPin(db, { userId: bilal.id, pin: "1111" })).toMatchObject({ id: bilal.id });
  });

  it("cash stays in its own branch's drawer; bank accounts are shared; the owner can move cash between branches", async () => {
    const k = await karachi();
    const till = await createDevice(db, { businessId: biz(), branchId: k.id });
    const kctx = await contextOf(till.id);
    await stockIn(kctx.warehouseId, 5);
    await expect(sale(kctx, main.cashAccountId)).rejects.toThrow(
      "Cash In Hand is another branch's cash. Use this branch's cash or a bank account.",
    );
    await expect(
      recordPartyPayment(
        db,
        { businessId: biz(), branchId: k.id },
        { partyId: customerId, accountId: main.cashAccountId, direction: "in", amount: 100, date: Date.now() },
      ),
    ).rejects.toThrow("another branch's cash");
    const bank = await createAccount(
      db,
      { businessId: biz(), branchId: k.id },
      { name: "Meezan", type: "bank", openingBalance: 0 },
    );
    expect(bank.branchId).toBeNull(); // shared by every branch
    await sale(kctx, bank.id);
    await sale(kctx, kctx.cashAccountId);
    await transferMoney(
      db,
      { businessId: biz() },
      { fromAccountId: kctx.cashAccountId, toAccountId: main.cashAccountId, amount: 18000, date: Date.now() },
    );
  });

  it("only this business's branches and places are seen", async () => {
    const other = await completeOnboarding(db, {
      language: "en",
      businessName: "Other",
      businessType: "general_store",
      owner: { name: "O", pin: "1234" },
    });
    await karachi();
    expect((await listBranches(db, other.context.business.id)).map((b) => b.name)).toEqual(["Main Branch"]);
    expect((await listWarehouses(db, { businessId: other.context.business.id })).map((w) => w.name)).toEqual(["Shop"]);
    await expect(updateBranch(db, other.context.business.id, { id: main.branchId, name: "Hijack" })).rejects.toThrow(
      "That branch doesn't exist.",
    );
    await expect(closeWarehouse(db, other.context.business.id, { id: main.warehouseId, closed: true })).rejects.toThrow(
      "That godown doesn't exist.",
    );
    expect((await db.select().from(warehouses).where(eq(warehouses.businessId, other.context.business.id))).length).toBe(1);
  });

  it("the upgrade puts an existing shop's godowns, tills and cash at its main branch; banks become shared; owners business-wide", async (ctx) => {
    if (isMysql(db)) ctx.skip(); // the same SQL runs on MariaDB; executed here through SQLite's own client
    const businessId = (await insertRow(db, businesses, { name: "Old shop", businessType: "retail" })).id;
    const first = await insertRow(db, branches, { businessId, name: "Main Branch", createdAt: 1000 });
    await insertRow(db, branches, { businessId, name: "Later", createdAt: 2000 });
    const store = await insertRow(db, warehouses, { businessId, branchId: first.id, name: "Main Warehouse", createdAt: 1000 });
    const loose = await insertRow(db, warehouses, { businessId, name: "Central store", createdAt: 1500 });
    const till = await insertRow(db, devices, { businessId, code: "A", name: "Till A" });
    const cash = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    const bank = await insertRow(db, accounts, { businessId, branchId: first.id, name: "HBL", type: "bank" });
    const owner = await insertRow(db, users, { businessId, branchId: first.id, name: "Owner", role: "owner", pinHash: "x" });
    const cashier = await insertRow(db, users, { businessId, name: "Bilal", role: "cashier", pinHash: "x" });

    const migration = readFileSync(new URL("../../../db/migrations/0051_backfill_branches.sql", import.meta.url), "utf8");
    (db as unknown as { $client: { exec: (sql: string) => void } }).$client.exec(migration);

    const row = async <T extends typeof warehouses | typeof devices | typeof accounts | typeof users>(t: T, id: string) =>
      (await db.select().from(t).where(eq(t.id, id)))[0]!;
    expect(await row(warehouses, store.id)).toMatchObject({ branchId: first.id, kind: "shop" });
    expect(await row(warehouses, loose.id)).toMatchObject({ branchId: first.id, kind: "godown" });
    expect(await row(devices, till.id)).toMatchObject({ branchId: first.id });
    expect(await row(accounts, cash.id)).toMatchObject({ branchId: first.id });
    expect(await row(accounts, bank.id)).toMatchObject({ branchId: null });
    expect(await row(users, owner.id)).toMatchObject({ branchId: null });
    expect(await row(users, cashier.id)).toMatchObject({ branchId: null });
  });
});
