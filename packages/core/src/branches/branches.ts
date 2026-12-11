import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  accounts,
  branches,
  devices,
  shifts,
  stockLedger,
  users,
  warehouses,
  type Branch,
  type Warehouse,
} from "@business-suite/db";
import { formatMoney, type UserRole } from "@business-suite/types";
import { setNewBranchItems } from "../inventory/item-branches";
import { transferOnTheWay } from "../inventory/stock-transfers";
import { insertRow, updateRow, withTransaction, type Db } from "../lib/db";
import { accountBalanceInTx } from "../accounts/get-account-balance";
import { checkAccountName } from "../accounts/update-account";
import {
  createBranchSchema,
  updateBranchSchema,
  closeBranchSchema,
  createWarehouseSchema,
  updateWarehouseSchema,
  closeWarehouseSchema,
  type CreateBranchInput,
  type UpdateBranchInput,
  type CloseBranchInput,
  type CreateWarehouseInput,
  type UpdateWarehouseInput,
  type CloseWarehouseInput,
} from "../validation/branch.schema";

/**
 * Branches (plans/research/branches.md): one business, many shops. Each branch has its tills,
 * staff, stock places (one shop + godowns) and cash drawer. Nothing is ever deleted: a branch or
 * godown is closed (archived) only once it is empty, and can be reopened.
 */

export interface BranchPlace {
  id: string;
  name: string;
  kind: Warehouse["kind"];
  address: string | null;
  archivedAt: number | null;
}

export interface BranchSummary extends Pick<Branch, "id" | "name" | "address" | "phone" | "archivedAt" | "createdAt"> {
  /** The oldest open branch: where old data lives and new tills go by default. */
  isMain: boolean;
  places: BranchPlace[];
  tills: { id: string; code: string; name: string }[];
  staff: { id: string; name: string; role: string }[];
  cashAccountId: string | null;
}

/** Roles that always work at one branch once a business has more than one. */
export const BRANCH_ROLES: UserRole[] = ["cashier", "stock_keeper"];

const byAge = <T extends { createdAt: number; id: string }>(a: T, b: T) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);

/** Every branch (open first, oldest first) with its places, tills, active staff and cash drawer. */
export async function listBranches(db: Db, businessId: string): Promise<BranchSummary[]> {
  const rows = (await db.select().from(branches).where(eq(branches.businessId, businessId))).sort(byAge);
  const places = await db
    .select()
    .from(warehouses)
    .where(and(eq(warehouses.businessId, businessId), ne(warehouses.kind, "transit")))
    .orderBy(asc(warehouses.createdAt), asc(warehouses.id));
  const tills = await db
    .select({ id: devices.id, code: devices.code, name: devices.name, branchId: devices.branchId })
    .from(devices)
    .where(eq(devices.businessId, businessId))
    .orderBy(asc(devices.code));
  const staff = await db
    .select({ id: users.id, name: users.name, role: users.role, branchId: users.branchId })
    .from(users)
    .where(and(eq(users.businessId, businessId), isNull(users.archivedAt)))
    .orderBy(asc(users.name));
  const cash = await db
    .select({ id: accounts.id, branchId: accounts.branchId, createdAt: accounts.createdAt })
    .from(accounts)
    .where(and(eq(accounts.businessId, businessId), eq(accounts.type, "cash"), isNull(accounts.archivedAt)))
    .orderBy(asc(accounts.createdAt), asc(accounts.id));
  const mainId = rows.find((b) => b.archivedAt == null)?.id;

  return rows
    .sort((a, b) => Number(a.archivedAt != null) - Number(b.archivedAt != null))
    .map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      phone: b.phone,
      archivedAt: b.archivedAt,
      createdAt: b.createdAt,
      isMain: b.id === mainId,
      // The shop first, then godowns in the order they were added.
      places: places
        .filter((w) => w.branchId === b.id)
        .sort((x, y) => Number(x.kind !== "shop") - Number(y.kind !== "shop"))
        .map(({ id, name, kind, address, archivedAt }) => ({ id, name, kind, address, archivedAt })),
      tills: tills.filter((d) => d.branchId === b.id).map(({ id, code, name }) => ({ id, code, name })),
      staff: staff.filter((u) => u.branchId === b.id).map(({ id, name, role }) => ({ id, name, role })),
      cashAccountId: cash.find((a) => a.branchId === b.id)?.id ?? null,
    }));
}

async function openBranches(tx: Db, businessId: string): Promise<Branch[]> {
  return tx
    .select()
    .from(branches)
    .where(and(eq(branches.businessId, businessId), isNull(branches.archivedAt)))
    .orderBy(asc(branches.createdAt), asc(branches.id));
}

/** A branch of this business; throws in plain words otherwise. */
export async function findBranch(tx: Db, businessId: string, branchId: string, { open = false } = {}): Promise<Branch> {
  const [branch] = await tx
    .select()
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.businessId, businessId)))
    .limit(1);
  if (!branch) throw new Error("That branch doesn't exist.");
  if (open && branch.archivedAt != null) throw new Error(`${branch.name} is closed. Reopen it first.`);
  return branch;
}

async function checkBranchName(tx: Db, businessId: string, name: string, exceptId?: string) {
  const rows = await tx
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(eq(branches.businessId, businessId));
  if (rows.some((b) => b.id !== exceptId && b.name.trim().toLowerCase() === name.toLowerCase())) {
    throw new Error(`There is already a branch called ${name}.`);
  }
}

const cashDrawerName = (branchName: string) => `Cash – ${branchName}`;

/**
 * Adds a branch with its shop and its own cash drawer. When the business goes from one branch to
 * two, cashiers and stock keepers who had no branch are placed at the main branch, so nobody can
 * suddenly sell at every branch. A `mainName` renames the main branch first, all or nothing.
 * `items` sets which of the existing items the new branch sells (setNewBranchItems).
 */
export async function createBranch(db: Db, businessId: string, rawInput: CreateBranchInput): Promise<Branch> {
  const input = createBranchSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [main] = await openBranches(tx, businessId);
    if (main && input.mainName && input.mainName !== main.name)
      await updateBranch(tx, businessId, {
        id: main.id,
        name: input.mainName,
        address: main.address ?? "",
        phone: main.phone ?? "",
      });
    await checkBranchName(tx, businessId, input.name);
    const branch = await insertRow(tx, branches, {
      businessId,
      name: input.name,
      address: input.address || null,
      phone: input.phone || null,
    });
    await insertRow(tx, warehouses, { businessId, branchId: branch.id, name: "Shop", kind: "shop" });
    await setNewBranchItems(tx, businessId, branch.id, input.items);
    await checkAccountName(tx, businessId, cashDrawerName(input.name));
    await insertRow(tx, accounts, { businessId, branchId: branch.id, name: cashDrawerName(input.name), type: "cash" });
    if (main) {
      const unplaced = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.businessId, businessId), isNull(users.branchId), inArray(users.role, BRANCH_ROLES)));
      for (const u of unplaced) await updateRow(tx, users, u.id, { branchId: main.id });
    }
    return branch;
  });
}

/** Renames a branch (its cash drawer follows the new name when it still has the default one). */
export async function updateBranch(db: Db, businessId: string, rawInput: UpdateBranchInput): Promise<Branch> {
  const input = updateBranchSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const branch = await findBranch(tx, businessId, input.id);
    await checkBranchName(tx, businessId, input.name, branch.id);
    if (branch.name !== input.name) {
      const [drawer] = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.branchId, branch.id), eq(accounts.name, cashDrawerName(branch.name))))
        .limit(1);
      if (drawer) {
        await checkAccountName(tx, businessId, cashDrawerName(input.name), drawer.id);
        await updateRow(tx, accounts, drawer.id, { name: cashDrawerName(input.name) });
      }
    }
    return updateRow(tx, branches, branch.id, { name: input.name, address: input.address || null, phone: input.phone || null });
  });
}

/** Item names of anything still in these places (for a plain refusal), at most a few. */
async function stockStillIn(tx: Db, placeIds: string[]): Promise<boolean> {
  if (!placeIds.length) return false;
  const [row] = await tx
    .select({ itemId: stockLedger.itemId })
    .from(stockLedger)
    .where(inArray(stockLedger.warehouseId, placeIds))
    .groupBy(stockLedger.itemId, stockLedger.warehouseId)
    .having(sql`SUM(${stockLedger.changeQty}) <> 0`)
    .limit(1);
  return row != null;
}

const names = (list: { name: string }[]) => list.map((x) => x.name).join(", ");

/**
 * Closes a branch once nothing is left at it: no tills, no staff, no stock, no cash. Its shop,
 * godowns and cash drawer close with it. Reopening brings back the branch, its shop and its drawer.
 */
export async function closeBranch(db: Db, businessId: string, rawInput: CloseBranchInput): Promise<Branch> {
  const input = closeBranchSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const branch = await findBranch(tx, businessId, input.id);
    if (input.closed === (branch.archivedAt != null)) return branch;
    const now = Date.now();
    const places = await tx.select().from(warehouses).where(eq(warehouses.branchId, branch.id));
    const drawers = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.branchId, branch.id), eq(accounts.type, "cash")));

    if (!input.closed) {
      const shop = places.find((p) => p.kind === "shop") ?? places[0];
      if (shop) await updateRow(tx, warehouses, shop.id, { archivedAt: null });
      const drawer = drawers[0];
      if (drawer) await updateRow(tx, accounts, drawer.id, { archivedAt: null });
      return updateRow(tx, branches, branch.id, { archivedAt: null });
    }

    if ((await openBranches(tx, businessId)).length <= 1) throw new Error("This is your only branch, so it can't be closed.");
    const tills = await tx
      .select({ name: devices.name, code: devices.code })
      .from(devices)
      .where(eq(devices.branchId, branch.id));
    if (tills.length) {
      throw new Error(`Move ${branch.name}'s tills (${tills.map((t) => t.code).join(", ")}) to another branch first.`);
    }
    const staff = await tx
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.branchId, branch.id), isNull(users.archivedAt)));
    if (staff.length) throw new Error(`Move or switch off ${branch.name}'s staff first (${names(staff)}).`);
    if (
      await stockStillIn(
        tx,
        places.map((p) => p.id),
      )
    ) {
      throw new Error(`${branch.name} still has stock. Move it to another branch first.`);
    }
    await checkNoTransferOnTheWay(
      tx,
      businessId,
      places.map((p) => p.id),
    );
    for (const d of drawers) {
      const balance = await accountBalanceInTx(tx, { businessId, accountId: d.id });
      if (balance !== 0) throw new Error(`${d.name} still has ${formatMoney(balance)}. Move the money out first.`);
    }
    for (const p of places.filter((p) => p.archivedAt == null)) await updateRow(tx, warehouses, p.id, { archivedAt: now });
    for (const d of drawers.filter((d) => d.archivedAt == null)) await updateRow(tx, accounts, d.id, { archivedAt: now });
    return updateRow(tx, branches, branch.id, { archivedAt: now });
  });
}

async function checkNoTransferOnTheWay(tx: Db, businessId: string, placeIds: string[]) {
  const number = await transferOnTheWay(tx, businessId, placeIds);
  if (number) throw new Error(`${number} is still on its way. Receive it or close it first.`);
}

async function findPlace(tx: Db, businessId: string, id: string): Promise<Warehouse> {
  const [place] = await tx
    .select()
    .from(warehouses)
    .where(and(eq(warehouses.id, id), eq(warehouses.businessId, businessId)))
    .limit(1);
  if (!place || place.kind === "transit") throw new Error("That godown doesn't exist.");
  return place;
}

async function checkPlaceName(tx: Db, branchId: string, name: string, exceptId?: string) {
  const rows = await tx
    .select({ id: warehouses.id, name: warehouses.name })
    .from(warehouses)
    .where(eq(warehouses.branchId, branchId));
  if (rows.some((w) => w.id !== exceptId && w.name.trim().toLowerCase() === name.toLowerCase())) {
    throw new Error(`This branch already has a place called ${name}.`);
  }
}

/** Adds a godown to an open branch. */
export async function createWarehouse(db: Db, businessId: string, rawInput: CreateWarehouseInput): Promise<Warehouse> {
  const input = createWarehouseSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const branch = await findBranch(tx, businessId, input.branchId, { open: true });
    await checkPlaceName(tx, branch.id, input.name);
    return insertRow(tx, warehouses, {
      businessId,
      branchId: branch.id,
      name: input.name,
      address: input.address || null,
      kind: "godown",
    });
  });
}

/** Renames a shop or godown, or changes its address. */
export async function updateWarehouse(db: Db, businessId: string, rawInput: UpdateWarehouseInput): Promise<Warehouse> {
  const input = updateWarehouseSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const place = await findPlace(tx, businessId, input.id);
    if (place.branchId) await checkPlaceName(tx, place.branchId, input.name, place.id);
    return updateRow(tx, warehouses, place.id, { name: input.name, address: input.address || null });
  });
}

/** Closes an empty godown (a branch's shop closes only with its branch) or reopens one. */
export async function closeWarehouse(db: Db, businessId: string, rawInput: CloseWarehouseInput): Promise<Warehouse> {
  const input = closeWarehouseSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const place = await findPlace(tx, businessId, input.id);
    if (input.closed === (place.archivedAt != null)) return place;
    if (input.closed) {
      if (place.kind === "shop") throw new Error("The branch's shop can't be closed on its own. Close the branch instead.");
      if (await stockStillIn(tx, [place.id])) throw new Error(`${place.name} still has stock. Move it out first.`);
      await checkNoTransferOnTheWay(tx, businessId, [place.id]);
    } else if (place.branchId) {
      await findBranch(tx, businessId, place.branchId, { open: true });
    }
    return updateRow(tx, warehouses, place.id, { archivedAt: input.closed ? Date.now() : null });
  });
}

/** Open shifts on these tills (a till can't change branch mid-shift). */
export async function openShiftOn(tx: Db, businessId: string, deviceCode: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.businessId, businessId), eq(shifts.deviceCode, deviceCode), isNull(shifts.closedAt)))
    .limit(1);
  return row != null;
}
