import { and, eq, isNull } from "drizzle-orm";
import { parties, type DbClient } from "@business-suite/db";
import { toPaisa, type PartyType } from "@business-suite/types";
import { blankToNull } from "../lib/image";
import { insertParty } from "../ledger/create-party";
import { canonicalArea } from "../ledger/party-areas";
import { importPartyRowSchema } from "../validation/import.schema";
import { phoneKey, textKey, type DuplicateMode, type ImportResult } from "./match-key";
import { withTransaction } from "../lib/db";

/**
 * Customers and suppliers from a spreadsheet. A row matches an existing party by phone when
 * it has one, otherwise by name and type. Duplicates are skipped, or their details and credit
 * terms updated — never their khata balance (that only moves through ledger entries). New
 * parties get their opening balance as the first khata entry.
 */
export async function importParties(
  db: DbClient,
  businessId: string,
  rows: unknown[],
  options: { duplicates: DuplicateMode; defaultType: PartyType },
): Promise<ImportResult> {
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };

  await withTransaction(db, async (tx) => {
    const existing = await tx
      .select({ id: parties.id, name: parties.name, phone: parties.phone, type: parties.type })
      .from(parties)
      // A deleted party isn't matched: the row makes a new one (as Items import does).
      .where(and(eq(parties.businessId, businessId), isNull(parties.deletedAt)));
    const byPhone = new Map(existing.filter((p) => phoneKey(p.phone)).map((p) => [phoneKey(p.phone), p.id]));
    const byName = new Map(existing.map((p) => [`${p.type}:${textKey(p.name)}`, p.id]));
    const seen = new Set<string>();

    for (const [index, raw] of rows.entries()) {
      const parsed = importPartyRowSchema.safeParse(raw);
      if (!parsed.success) {
        result.errors.push({ row: index + 1, message: parsed.error.issues[0]?.message ?? "Invalid row" });
        continue;
      }
      const row = { ...parsed.data, type: parsed.data.type ?? options.defaultType };
      const phone = phoneKey(row.phone);
      const nameKey = `${row.type}:${textKey(row.name)}`;
      const key = phone ? `phone:${phone}` : `name:${nameKey}`;
      if (seen.has(key)) {
        result.errors.push({ row: index + 1, message: "Same party as an earlier row in this file" });
        continue;
      }
      seen.add(key);

      const matchId = (phone && byPhone.get(phone)) || byName.get(nameKey);
      if (matchId) {
        if (options.duplicates === "skip") {
          result.skipped++;
          continue;
        }
        // Blank cells keep what's there; the khata balance never changes here.
        await tx
          .update(parties)
          .set({
            name: row.name,
            ...(row.phone !== undefined && { phone: blankToNull(row.phone) }),
            ...(row.address !== undefined && { address: blankToNull(row.address) }),
            ...(row.taxId !== undefined && { taxId: blankToNull(row.taxId) }),
            ...(row.strn !== undefined && { strn: blankToNull(row.strn) }),
            ...(row.province !== undefined && { province: row.province }),
            ...(row.area !== undefined && { area: await canonicalArea(tx, businessId, row.area) }),
            ...(row.creditLimit !== undefined && { creditLimit: toPaisa(row.creditLimit) }),
            ...(row.creditDays !== undefined && { creditDays: row.creditDays }),
          })
          .where(and(eq(parties.id, matchId), eq(parties.businessId, businessId)));
        result.updated++;
        continue;
      }

      const party = await insertParty(tx, businessId, row);
      if (phone) byPhone.set(phone, party.id);
      byName.set(nameKey, party.id);
      result.created++;
    }
  });

  return result;
}
