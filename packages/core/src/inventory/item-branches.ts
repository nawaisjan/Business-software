import { and, asc, eq, inArray, isNull, or, not, type SQL } from "drizzle-orm";
import { branches, categories, itemBranches, items, warehouses, type DbClient } from "@business-suite/db";
import { insertRow, updateRow, withTransaction, type Db } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { toPaisa } from "@business-suite/types";
import { findBranch } from "../branches/branches";
import {
  setItemBranchSchema,
  setItemAllBranchesSchema,
  type NewBranchItems,
  type SetItemAllBranchesInput,
  type SetItemBranchInput,
} from "../validation/branch.schema";

/*
 * Items per branch (plans/research/branches.md, B2). One shared item list; each branch sells its
 * own range at its own price. An item is sold at a branch when its item_branches row says so, else
 * when the item is for all branches (`items.all_branches`). A branch price replaces the item's
 * price there; packs follow it (factor × price). With one open branch none of this applies:
 * everything is sold at the item's own price, and nothing about branches is shown.
 */

const rowId = (businessId: string, itemId: string, branchId: string) =>
  fixedId("item-branch", businessId, `${itemId}:${branchId}`);

async function openBranchIds(db: DbClient, businessId: string): Promise<string[]> {
  const rows = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.businessId, businessId), isNull(branches.archivedAt)));
  return rows.map((r) => r.id);
}

/** Whether items can differ by branch: only once the business has two or more open branches. */
export async function branchesDiffer(db: DbClient, businessId: string): Promise<boolean> {
  return (await openBranchIds(db, businessId)).length > 1;
}

export interface BranchSelling {
  name: string;
  /** Sold at this branch. */
  sold: boolean;
  /** The price at this branch (paisa). */
  salePrice: number;
}

/** How each item sells at one branch (missing items are left out). */
export async function branchSelling(
  db: DbClient,
  businessId: string,
  branchId: string | null | undefined,
  itemIds: string[],
): Promise<Map<string, BranchSelling>> {
  if (!itemIds.length) return new Map();
  const differ = branchId != null && (await branchesDiffer(db, businessId));
  const rows = await db
    .select({
      id: items.id,
      name: items.name,
      salePrice: items.salePrice,
      allBranches: items.allBranches,
      sold: itemBranches.sold,
      branchPrice: itemBranches.salePrice,
    })
    .from(items)
    .leftJoin(itemBranches, and(eq(itemBranches.itemId, items.id), eq(itemBranches.branchId, branchId ?? "")))
    .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)])));
  return new Map(
    rows.map((r) => [
      r.id,
      differ
        ? { name: r.name, sold: r.sold ?? r.allBranches, salePrice: r.branchPrice ?? r.salePrice }
        : { name: r.name, sold: true, salePrice: r.salePrice },
    ]),
  );
}

/** Refuses a bill line for an item this branch doesn't sell (the till shows only its own items). */
export async function checkSoldAtBranch(
  db: DbClient,
  businessId: string,
  branchId: string | null | undefined,
  itemIds: string[],
) {
  if (!branchId) return;
  const notSold = [...(await branchSelling(db, businessId, branchId, itemIds)).values()].find((s) => !s.sold);
  if (notSold) {
    const branch = await findBranch(db, businessId, branchId);
    throw new Error(`${notSold.name} isn't sold at ${branch.name}. Switch it on for ${branch.name} on the item's page first.`);
  }
}

export interface ItemBranchView {
  branchId: string;
  name: string;
  sold: boolean;
  /** This branch's own price (paisa), or null when it uses the item's price. */
  ownPrice: number | null;
}

export interface ItemBranches {
  name: string;
  /** Branches without their own setting (new ones included) sell it. */
  allBranches: boolean;
  /** The item's own price (paisa). */
  salePrice: number;
  branches: ItemBranchView[];
}

/** The item's page: each open branch, whether it sells the item and at what price. */
export async function getItemBranches(db: DbClient, businessId: string, itemId: string): Promise<ItemBranches | null> {
  const [item] = await db
    .select({ name: items.name, allBranches: items.allBranches, salePrice: items.salePrice })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.businessId, businessId)))
    .limit(1);
  if (!item) return null;
  const rows = await db
    .select({ id: branches.id, name: branches.name, sold: itemBranches.sold, ownPrice: itemBranches.salePrice })
    .from(branches)
    .leftJoin(itemBranches, and(eq(itemBranches.branchId, branches.id), eq(itemBranches.itemId, itemId)))
    .where(and(eq(branches.businessId, businessId), isNull(branches.archivedAt)))
    .orderBy(asc(branches.createdAt), asc(branches.id));
  return {
    ...item,
    branches: rows.map((r) => ({ branchId: r.id, name: r.name, sold: r.sold ?? item.allBranches, ownPrice: r.ownPrice ?? null })),
  };
}

/** Writes one item's row for one branch (created on first use, with the same id on every till). */
async function putRow(
  tx: Db,
  businessId: string,
  itemId: string,
  branchId: string,
  values: { sold: boolean; salePrice?: number | null },
) {
  const id = rowId(businessId, itemId, branchId);
  const [existing] = await tx.select({ id: itemBranches.id }).from(itemBranches).where(eq(itemBranches.id, id)).limit(1);
  if (existing) return updateRow(tx, itemBranches, id, values);
  return insertRow(tx, itemBranches, { id, businessId, itemId, branchId, salePrice: null, ...values });
}

/**
 * Whether one branch sells the item, and its own price there (null = the item's price). An item
 * must stay on sale somewhere: switching off its last branch is refused.
 */
export async function setItemBranch(db: DbClient, businessId: string, rawInput: SetItemBranchInput) {
  const input = setItemBranchSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const branch = await findBranch(tx, businessId, input.branchId, { open: true });
    const current = await getItemBranches(tx, businessId, input.itemId);
    if (!current) throw new Error("That item doesn't exist.");
    if (!input.sold && !current.branches.some((b) => b.sold && b.branchId !== branch.id)) {
      throw new Error(
        `${branch.name} is the only branch selling this item. Keep it on, or switch it on at another branch first.`,
      );
    }
    return putRow(tx, businessId, input.itemId, branch.id, {
      sold: input.sold,
      salePrice: input.salePrice != null ? toPaisa(input.salePrice) : null,
    });
  });
}

/** Whether branches without their own setting (new ones included) sell the item. */
export async function setItemAllBranches(db: DbClient, businessId: string, rawInput: SetItemAllBranchesInput) {
  const input = setItemAllBranchesSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [item] = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.id, input.itemId), eq(items.businessId, businessId)))
      .limit(1);
    if (!item) throw new Error("That item doesn't exist.");
    if (!input.allBranches) {
      // Branches that only sold it by default keep selling it: their choice becomes their own.
      const current = (await getItemBranches(tx, businessId, input.itemId))!;
      const own = new Set(
        (
          await tx.select({ branchId: itemBranches.branchId }).from(itemBranches).where(eq(itemBranches.itemId, input.itemId))
        ).map((r) => r.branchId),
      );
      for (const b of current.branches)
        if (!own.has(b.branchId)) await putRow(tx, businessId, input.itemId, b.branchId, { sold: true });
    }
    return updateRow(tx, items, item.id, { allBranches: input.allBranches });
  });
}

/**
 * Stock arriving at a place (a purchase, stock added, a transfer received) puts the item on sale
 * at that place's branch too: goods on its shelves must be sellable. Call inside the stock-writing
 * transaction, after checking the place.
 */
export async function markSoldAt(tx: Db, businessId: string, warehouseId: string, itemIds: string[]) {
  const [place] = await tx
    .select({ branchId: warehouses.branchId })
    .from(warehouses)
    .where(and(eq(warehouses.id, warehouseId), eq(warehouses.businessId, businessId)))
    .limit(1);
  const branchId = place?.branchId;
  if (!branchId || !itemIds.length) return;
  const selling = await tx
    .select({ id: items.id, allBranches: items.allBranches, sold: itemBranches.sold })
    .from(items)
    .leftJoin(itemBranches, and(eq(itemBranches.itemId, items.id), eq(itemBranches.branchId, branchId)))
    .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)])));
  for (const r of selling) if (!(r.sold ?? r.allBranches)) await putRow(tx, businessId, r.id, branchId, { sold: true });
}

/**
 * A new branch's range (the Add branch step "Which items will it sell?"): every item, the items
 * of chosen categories (their sub-categories included), or none for now. Only the new branch's
 * rows are written; other branches are untouched. Call inside createBranch's transaction.
 */
export async function setNewBranchItems(tx: Db, businessId: string, branchId: string, choice: NewBranchItems) {
  let inRange: SQL | undefined;
  if (choice.mode === "categories") {
    const ids = choice.categoryIds.length ? choice.categoryIds : [""];
    const children = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.businessId, businessId), inArray(categories.parentId, ids)));
    inRange = inArray(items.categoryId, [...ids, ...children.map((c) => c.id)]);
  }
  // Rows go only where the branch differs from the item's default.
  const differs =
    choice.mode === "all"
      ? eq(items.allBranches, false)
      : choice.mode === "none"
        ? eq(items.allBranches, true)
        : or(
            and(eq(items.allBranches, true), or(isNull(items.categoryId), not(inRange!))),
            and(eq(items.allBranches, false), inRange!),
          );
  const rows = await tx
    .select({ id: items.id, allBranches: items.allBranches })
    .from(items)
    .where(and(eq(items.businessId, businessId), differs));
  for (let i = 0; i < rows.length; i += 500) {
    await tx.insert(itemBranches).values(
      rows.slice(i, i + 500).map((r) => ({
        id: rowId(businessId, r.id, branchId),
        businessId,
        itemId: r.id,
        branchId,
        sold: !r.allBranches,
      })),
    );
  }
}
