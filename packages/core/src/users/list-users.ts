import { eq } from "drizzle-orm";
import { users, type DbClient } from "@business-suite/db";
import type { SafeUser } from "./types";

export async function listUsers(db: DbClient, businessId: string): Promise<SafeUser[]> {
  const rows = await db.select().from(users).where(eq(users.businessId, businessId));
  return rows.map(({ pinHash: _pinHash, ...safeUser }) => safeUser);
}
