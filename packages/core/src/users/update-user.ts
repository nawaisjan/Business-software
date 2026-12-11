import { and, eq, isNull, ne } from "drizzle-orm";
import { branches, users } from "@business-suite/db";
import { updateRow, withTransaction, type Db } from "../lib/db";
import { BRANCH_ROLES, findBranch } from "../branches/branches";
import { updateUserSchema, type UpdateUserInput } from "../validation/branch.schema";
import { toSafeUser, type SafeUser } from "./types";
import type { UserRole } from "@business-suite/types";

/**
 * The branch rule for a staff member (plans/research/branches.md): owners work across all branches;
 * once there is more than one branch, cashiers and stock keepers must work at one; a branch must be open.
 */
export async function checkStaffBranch(tx: Db, businessId: string, role: string, branchId: string | null | undefined): Promise<void> {
  if (branchId) {
    if (role === "owner") throw new Error("An owner works across all branches.");
    await findBranch(tx, businessId, branchId, { open: true });
    return;
  }
  if (!BRANCH_ROLES.includes(role as UserRole)) return;
  const open = await tx
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.businessId, businessId), isNull(branches.archivedAt)));
  if (open.length > 1) throw new Error("Choose the branch this person works at.");
}

/**
 * Edits a staff member: name, phone, role, branch, and switched on/off (someone who left keeps their
 * history but can't log in). Nobody can change their own role or switch themselves off, and the
 * business always keeps an active owner.
 */
export async function updateUser(db: Db, ctx: { businessId: string; actorId: string }, rawInput: UpdateUserInput): Promise<SafeUser> {
  const input = updateUserSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, input.id), eq(users.businessId, ctx.businessId)))
      .limit(1);
    if (!user) throw new Error("That staff member doesn't exist.");
    if (user.id === ctx.actorId) {
      if (input.role !== user.role) throw new Error("You can't change your own role.");
      if (!input.active) throw new Error("You can't switch off your own login.");
    }
    if (user.role === "owner" && (input.role !== "owner" || !input.active)) {
      const others = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.businessId, ctx.businessId), eq(users.role, "owner"), isNull(users.archivedAt), ne(users.id, user.id)));
      if (!others.length) throw new Error("The business needs at least one owner.");
    }
    if (input.active) await checkStaffBranch(tx, ctx.businessId, input.role, input.branchId);
    const archivedAt = input.active ? null : (user.archivedAt ?? Date.now());
    const updated = await updateRow(tx, users, user.id, {
      name: input.name,
      phone: input.phone || null,
      role: input.role,
      branchId: input.branchId,
      archivedAt,
    });
    return toSafeUser(updated);
  });
}
