// GENERATED from src/schema/pin-lockouts.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, bigint } from "drizzle-orm/mysql-core";
import { foreignId } from "./_helpers";
import { users } from "./users";

/**
 * Wrong-PIN lockouts, per device: a guess on one till locks that till (the server keeps its
 * own). Kept off `users` so a wrong PIN never edits, and syncs, the user record. A row exists
 * only while there are failed attempts; a correct PIN removes it.
 */
export const pinLockouts = mysqlTable("pin_lockouts", {
  userId: foreignId("user_id")
    .primaryKey()
    .references(() => users.id),
  /** Consecutive wrong PINs since the last successful login. */
  failedAttempts: bigint("failed_attempts", { mode: "number" }).notNull(),
  /** Unix ms until which PIN login is refused; null = not locked yet. */
  lockedUntil: bigint("locked_until", { mode: "number" }),
});

export type PinLockout = typeof pinLockouts.$inferSelect;
