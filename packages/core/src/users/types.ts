import type { User } from "@business-suite/db";

/**
 * A User row without its secrets (PIN and recovery-code hashes): the only shape ever allowed to
 * reach a screen. `hasRecoveryCode` says whether the owner has a recovery code for a forgotten PIN.
 */
export type SafeUser = Omit<User, "pinHash" | "recoveryCodeHash"> & { hasRecoveryCode: boolean };

export function toSafeUser(user: User): SafeUser {
  const { pinHash: _pinHash, recoveryCodeHash, ...safeUser } = user;
  return { ...safeUser, hasRecoveryCode: recoveryCodeHash != null };
}
