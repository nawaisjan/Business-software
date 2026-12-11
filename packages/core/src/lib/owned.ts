import { and, eq, inArray } from "drizzle-orm";
import { warehouses, accounts } from "@business-suite/db";
import type { Db } from "./db";

/**
 * The stock place a bill should use: the one chosen on it, or the till's shop (`fallback`). A chosen
 * place must be open and belong to the same branch as the till (plans/research/branches.md).
 */
export async function resolveWarehouse(
  db: Db,
  businessId: string,
  chosen: string | undefined,
  fallback: string,
): Promise<string> {
  if (!chosen || chosen === fallback) return fallback;
  const rows = await db
    .select({ id: warehouses.id, name: warehouses.name, branchId: warehouses.branchId, kind: warehouses.kind, archivedAt: warehouses.archivedAt })
    .from(warehouses)
    .where(and(eq(warehouses.businessId, businessId), inArray(warehouses.id, [chosen, fallback])));
  const row = rows.find((r) => r.id === chosen);
  if (!row || row.kind === "transit") throw new Error("That godown doesn't exist.");
  if (row.archivedAt != null) throw new Error(`${row.name} is closed.`);
  if (row.branchId !== rows.find((r) => r.id === fallback)?.branchId) throw new Error(`${row.name} belongs to another branch.`);
  return row.id;
}

/** Same for a cash/bank account chosen on a bill. */
export async function resolveAccount(
  db: Db,
  businessId: string,
  chosen: string | undefined,
  fallback: string | undefined,
  branchId?: string | null,
): Promise<string | undefined> {
  if (!chosen || chosen === fallback) return fallback;
  return (await openAccount(db, businessId, chosen, branchId)).id;
}

/**
 * The cash/bank/wallet accounts new money goes into or comes out of: they must belong to the
 * shop and be open. Reversals (void, edit, delete) skip this, so a closed account's history
 * can still be corrected. With `branchId` (the till's branch), a cash drawer must be that branch's:
 * banks and wallets are shared, cash is kept at one branch (plans/research/branches.md).
 */
export async function openAccounts(db: Db, businessId: string, ids: string[], branchId?: string | null) {
  const wanted = [...new Set(ids)];
  const rows = wanted.length
    ? await db
        .select({ id: accounts.id, name: accounts.name, type: accounts.type, branchId: accounts.branchId, archivedAt: accounts.archivedAt })
        .from(accounts)
        .where(and(eq(accounts.businessId, businessId), inArray(accounts.id, wanted)))
    : [];
  if (rows.length !== wanted.length) throw new Error("That account doesn't exist.");
  const closed = rows.find((r) => r.archivedAt != null);
  if (closed) throw new Error(`${closed.name} is closed. Reopen it in Cash & Bank to use it.`);
  const elsewhere = branchId ? rows.find((r) => r.type === "cash" && r.branchId && r.branchId !== branchId) : undefined;
  if (elsewhere) throw new Error(`${elsewhere.name} is another branch's cash. Use this branch's cash or a bank account.`);
  return rows;
}

export const openAccount = async (db: Db, businessId: string, id: string, branchId?: string | null) =>
  (await openAccounts(db, businessId, [id], branchId))[0]!;
