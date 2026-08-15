import { eq } from "drizzle-orm";
import { users, type DbClient } from "@business-suite/db";
import { verifyUserPinSchema, type VerifyUserPinInput } from "../validation/user.schema";
import { verifyPin } from "./pin-hash";
import type { SafeUser } from "./types";

/** Returns null for both "no such user" and "wrong PIN" — deliberately not distinguishable. */
export async function verifyUserPin(db: DbClient, rawInput: VerifyUserPinInput): Promise<SafeUser | null> {
  const input = verifyUserPinSchema.parse(rawInput);

  const [user] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
  if (!user || !verifyPin(input.pin, user.pinHash)) {
    return null;
  }

  const { pinHash: _pinHash, ...safeUser } = user;
  return safeUser;
}
