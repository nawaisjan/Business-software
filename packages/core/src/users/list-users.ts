import { eq, asc } from "drizzle-orm";
import { users, type DbClient } from "@business-suite/db";
import { toSafeUser, type SafeUser } from "./types";

export async function listUsers(db: DbClient, businessId: string): Promise<SafeUser[]> {
  const rows = await db.select().from(users).where(eq(users.businessId, businessId)).orderBy(asc(users.createdAt), asc(users.name));
  return rows.map(toSafeUser);
}
