import { and, eq } from "drizzle-orm";
import { users, pinLockouts, type DbClient, type User } from "@business-suite/db";
import { updateRow } from "../lib/db";
import { newCode, normalizeCode } from "../lib/codes";
import {
  changePinSchema,
  recoverPinSchema,
  resetPinSchema,
  type ChangePinInput,
  type RecoverPinInput,
  type ResetPinInput,
} from "../validation/user.schema";
import { hashPin, verifyPin } from "./pin-hash";
import { checkWithLockout } from "./verify-user-pin";
import { toSafeUser, type SafeUser } from "./types";

/**
 * Changing, resetting and recovering PINs (plans/research/web-app.md). Owners, staff and tills
 * all work offline, so recovery can't depend on the internet: the owner keeps a one-time
 * recovery code from setup (16 characters, ~10^23 possibilities, stored only as a slow hash).
 */

const RECOVERY_CODE_LENGTH = 16;
/** A fresh recovery code (to be hashed and stored by the caller). */
export const newRecoveryCodeValue = () => newCode(RECOVERY_CODE_LENGTH);

async function userIn(db: DbClient, businessId: string, userId: string): Promise<User> {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, businessId)))
    .limit(1);
  if (!user) throw new Error("That staff member wasn't found.");
  return user;
}

const setPin = async (db: DbClient, userId: string, newPin: string, extra: Partial<User> = {}) =>
  toSafeUser(await updateRow(db, users, userId, { pinHash: await hashPin(newPin), ...extra }));

/** Logged in: the current PIN proves it's them (wrong ones count towards the lock), then the new one is set. */
export async function changeUserPin(
  db: DbClient,
  ctx: { businessId: string; userId: string },
  rawInput: ChangePinInput,
  now = Date.now(),
): Promise<SafeUser> {
  const input = changePinSchema.parse(rawInput);
  const user = await userIn(db, ctx.businessId, ctx.userId);
  if (!(await checkWithLockout(db, user.id, () => verifyPin(input.currentPin, user.pinHash), now))) {
    throw new Error("Your current PIN is wrong.");
  }
  return setPin(db, user.id, input.newPin);
}

/**
 * The owner gives someone who forgot their PIN a new one, and clears their lock on this device.
 * Not the owner's own PIN: they change it (current PIN) or recover it (recovery code).
 */
export async function resetUserPin(db: DbClient, ctx: { businessId: string; actorId: string }, rawInput: ResetPinInput): Promise<SafeUser> {
  const input = resetPinSchema.parse(rawInput);
  const user = await userIn(db, ctx.businessId, input.userId);
  if (user.id === ctx.actorId || user.role === "owner")
    throw new Error("An owner's PIN can only be changed by the owner, or recovered with the recovery code.");
  const updated = await setPin(db, user.id, input.newPin);
  await db.delete(pinLockouts).where(eq(pinLockouts.userId, user.id));
  return updated;
}

/** A new recovery code for an owner (shown once); the previous one stops working. */
export async function newRecoveryCode(db: DbClient, ctx: { businessId: string; userId: string }): Promise<string> {
  const user = await userIn(db, ctx.businessId, ctx.userId);
  if (user.role !== "owner") throw new Error("Only the owner has a recovery code.");
  const code = newRecoveryCodeValue();
  await updateRow(db, users, user.id, { recoveryCodeHash: await hashPin(code) });
  return code;
}

/**
 * The owner forgot their PIN: the recovery code sets a new PIN and is used up; a new code comes
 * back to be saved. Wrong codes count towards the same lock as wrong PINs. Returns null for a
 * wrong code (and for anyone who isn't an owner with a code), never saying which.
 */
export async function recoverOwnerPin(
  db: DbClient,
  ctx: { businessId: string },
  rawInput: RecoverPinInput,
  now = Date.now(),
): Promise<{ user: SafeUser; recoveryCode: string } | null> {
  const input = recoverPinSchema.parse(rawInput);
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, input.userId), eq(users.businessId, ctx.businessId)))
    .limit(1);
  if (!user || user.role !== "owner" || !user.recoveryCodeHash) return null;
  const hash = user.recoveryCodeHash;
  const code = normalizeCode(input.code, RECOVERY_CODE_LENGTH);
  if (!(await checkWithLockout(db, user.id, async () => !!code && verifyPin(code, hash), now))) return null;

  const recoveryCode = newRecoveryCodeValue();
  const updated = await setPin(db, user.id, input.newPin, { recoveryCodeHash: await hashPin(recoveryCode) });
  return { user: updated, recoveryCode };
}
