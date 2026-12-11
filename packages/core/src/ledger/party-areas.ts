import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { parties, type DbClient } from "@business-suite/db";
import type { Db } from "../lib/db";

/**
 * An area as typed ("  saddar ") → the spelling already in use ("Saddar"), so one area never
 * splits into two by case or spacing. Blank → null (no area).
 */
export async function canonicalArea(tx: Db, businessId: string, area: string | null | undefined): Promise<string | null> {
  const typed = area?.trim().replace(/\s+/g, " ");
  if (!typed) return null;
  const [existing] = await tx
    .select({ area: parties.area })
    .from(parties)
    .where(and(eq(parties.businessId, businessId), sql`LOWER(${parties.area}) = ${typed.toLowerCase()}`))
    .limit(1);
  return existing?.area ?? typed;
}

/** Every area in use, A–Z: suggestions in the party form and the khata/ageing filters. */
export async function listPartyAreas(db: DbClient, businessId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ area: parties.area })
    .from(parties)
    .where(and(eq(parties.businessId, businessId), isNotNull(parties.area)))
    .orderBy(asc(parties.area));
  return rows.map((r) => r.area!);
}
