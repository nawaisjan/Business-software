import type { User } from "@business-suite/db";

/** A User row with pinHash stripped — the only shape ever allowed to reach the renderer. */
export type SafeUser = Omit<User, "pinHash">;
