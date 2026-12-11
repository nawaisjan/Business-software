import { eq } from "drizzle-orm";
import { users, pinLockouts, type DbClient } from "@business-suite/db";
import { withTransaction } from "../lib/db";
import { verifyUserPinSchema, type VerifyUserPinInput } from "../validation/user.schema";
import { verifyPin } from "./pin-hash";
import { toSafeUser, type SafeUser } from "./types";

/** Wrong PINs allowed before the first lockout. */
export const PIN_ATTEMPTS_BEFORE_LOCK = 5;
const FIRST_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;

/** Thrown while a user's PIN login is locked; the message tells the user when to retry. */
export class PinLockedError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`Too many wrong PINs. Try again in ${formatWait(retryAfterMs)}.`);
    this.name = "PinLockedError";
  }
}

function formatWait(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** 5th wrong PIN → 30 s, then doubling per further wrong PIN, capped at 15 min. */
function lockDurationMs(failedAttempts: number): number {
  const extra = failedAttempts - PIN_ATTEMPTS_BEFORE_LOCK;
  return Math.min(FIRST_LOCK_MS * 2 ** extra, MAX_LOCK_MS);
}

/**
 * Runs one secret check (a PIN or a recovery code) for a user under the per-device lockout: after
 * PIN_ATTEMPTS_BEFORE_LOCK consecutive failures the user is locked on this device for a growing
 * period (`pin_lockouts`, so restarting the app doesn't reset it). Checks during a lock throw
 * PinLockedError without running; a success clears the count. Recovery codes share the count,
 * so they can't be used to get around a PIN lock.
 */
export async function checkWithLockout(db: DbClient, userId: string, check: () => Promise<boolean>, now: number = Date.now()): Promise<boolean> {
  const lockoutOf = async (tx: DbClient) => (await tx.select().from(pinLockouts).where(eq(pinLockouts.userId, userId)).limit(1))[0];

  const lockout = await lockoutOf(db);
  if (lockout?.lockedUntil != null && lockout.lockedUntil > now) throw new PinLockedError(lockout.lockedUntil - now);

  // Checked outside the transaction: hashing is slow and a transaction only waits on the database.
  const correct = await check();
  const lockedUntil = await withTransaction(db, async (tx) => {
    const current = await lockoutOf(tx);
    if (correct) {
      if (current) await tx.delete(pinLockouts).where(eq(pinLockouts.userId, userId));
      return null;
    }
    const failedAttempts = (current?.failedAttempts ?? 0) + 1;
    const until = failedAttempts >= PIN_ATTEMPTS_BEFORE_LOCK ? now + lockDurationMs(failedAttempts) : null;
    if (current) await tx.update(pinLockouts).set({ failedAttempts, lockedUntil: until }).where(eq(pinLockouts.userId, userId));
    else await tx.insert(pinLockouts).values({ userId, failedAttempts, lockedUntil: until });
    return until;
  });

  if (lockedUntil != null) throw new PinLockedError(lockedUntil - now);
  return correct;
}

/**
 * Returns null for "no such user", "switched off" and "wrong PIN" alike — deliberately not
 * distinguishable. (Which branch they may log in at is the caller's check: it knows the till.)
 */
export async function verifyUserPin(db: DbClient, rawInput: VerifyUserPinInput, now: number = Date.now()): Promise<SafeUser | null> {
  const input = verifyUserPinSchema.parse(rawInput);
  const [user] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
  if (!user || user.archivedAt != null) return null;
  return (await checkWithLockout(db, user.id, () => verifyPin(input.pin, user.pinHash), now)) ? toSafeUser(user) : null;
}
