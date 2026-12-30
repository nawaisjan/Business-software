import { and, asc, eq, or, sql, type SQL } from "drizzle-orm";
import { items, parties, type DbClient } from "@business-suite/db";
import { containsPattern, likeEscaped } from "../lib/sql";
import { isMysql } from "../lib/db";

/**
 * Full-text search over items and parties (plans/research/search.md). The only database-specific
 * module in core besides lib/db.ts:
 * - SQLite (desktop): FTS5 tables kept in step by triggers (migration 0019), ranked by bm25.
 * - MariaDB (server): FULLTEXT indexes (migrations-mysql 0001), MATCH … AGAINST in boolean mode.
 * Both take the same words, and both fall back to "contains" when no word starts that way.
 */

/** Characters with a meaning in FTS5 or MySQL boolean mode; never passed through from what someone typed. */
// Anything but letters, marks (Urdu diacritics), digits and "_" splits words, as both indexes do.
// Listing syntax characters one by one missed some ("%", "#", "&"), which MariaDB's boolean mode rejects.
const FTS_SYNTAX = /[^\p{L}\p{M}\p{N}_]+/gu;

/** A number typed for a phone: digits only, without the leading 0 / 92. */
function nationalDigits(word: string): string | null {
  if (!/^[\d+\-() ]+$/.test(word)) return null;
  let digits = word.replace(/\D/g, "");
  if (digits.startsWith("0092")) digits = digits.slice(4);
  else if (digits.startsWith("92") && digits.length > 4) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return digits || null;
}

/** What someone typed → the words to match as prefixes (a whole phone number is one word). */
function searchWords(text: string, options: { phones?: boolean } = {}): string[] {
  // A whole phone number typed with spaces ("0300 123 4567", "+92 300…") is one number.
  const phone = options.phones ? nationalDigits(text.trim()) : null;
  if (phone) return [phone];
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/)
    .flatMap((w) => w.replace(FTS_SYNTAX, " ").split(/\s+/))
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * The FTS5 query for what someone typed: every word a prefix ("pana 500" → "pana"* "500"*).
 * Words inside codes ("PAN-500") are split the way the index splits them. Null when nothing's left.
 */
export function toFtsQuery(text: string, options: { phones?: boolean } = {}): string | null {
  const words = searchWords(text, options);
  return words.length ? words.map((w) => `"${w}"*`).join(" ") : null;
}

interface SearchTarget {
  table: typeof items | typeof parties;
  ftsTable: "items_fts" | "parties_fts";
  /** FULLTEXT columns on MariaDB, in index order. */
  columns: SQL;
  /** The name-only FULLTEXT index on MariaDB (ranks name matches first, like bm25's weights). */
  nameColumn: SQL;
  name: typeof items.name | typeof parties.name;
  businessId: typeof items.businessId | typeof parties.businessId;
  id: typeof items.id | typeof parties.id;
  /** "Contains" fallback when no word starts that way. */
  fallback: (pattern: string, digits: string | null) => SQL | undefined;
}

const ITEMS: SearchTarget = {
  table: items,
  ftsTable: "items_fts",
  columns: sql`${items.name}, ${items.sku}, ${items.category}, ${items.formula}`,
  nameColumn: sql`${items.name}`,
  name: items.name,
  businessId: items.businessId,
  id: items.id,
  fallback: (pattern) =>
    or(likeEscaped(items.name, pattern), likeEscaped(items.sku, pattern), likeEscaped(items.formula, pattern)),
};

const PARTIES: SearchTarget = {
  table: parties,
  ftsTable: "parties_fts",
  columns: sql`${parties.name}, ${parties.phone}, ${parties.address}`,
  nameColumn: sql`${parties.name}`,
  name: parties.name,
  businessId: parties.businessId,
  id: parties.id,
  // Phones also compare digits only, so "03001234567" finds "0300-123 4567" on either database.
  fallback: (pattern, digits) =>
    or(
      likeEscaped(parties.name, pattern),
      likeEscaped(parties.phone, pattern),
      digits ? sql`REPLACE(REPLACE(REPLACE(${parties.phone}, ' ', ''), '-', ''), '+', '') LIKE ${`%${digits}%`}` : undefined,
    ),
};

/** Best matches first, from the index; or "contains" matches when no word starts that way. */
async function search(db: DbClient, target: SearchTarget, businessId: string, text: string, limit: number, phones: boolean): Promise<string[]> {
  const words = searchWords(text, { phones });
  if (!words.length) return [];
  let hits: { id: string }[];
  if (isMysql(db)) {
    // MariaDB: every word required, as a prefix ("+pana* +500*"), ranked by FULLTEXT relevance.
    const query = words.map((w) => `+${w}*`).join(" ");
    const match = sql`MATCH(${target.columns}) AGAINST (${query} IN BOOLEAN MODE)`;
    const nameMatch = sql`MATCH(${target.nameColumn}) AGAINST (${query} IN BOOLEAN MODE)`;
    const [rows] = await (db as unknown as { execute: (q: SQL) => Promise<[unknown]> }).execute(sql`
      SELECT ${target.id} AS id FROM ${target.table}
      WHERE ${target.businessId} = ${businessId} AND ${match}
      ORDER BY ${nameMatch} DESC, ${match} DESC, ${target.name}
      LIMIT ${limit}`);
    hits = rows as { id: string }[];
  } else {
    // SQLite: the FTS5 table shares rowids with the source table; bm25 weights name > code/phone > the rest
    // (items: category, formula; parties: address). A weight past the table's last column is ignored.
    const fts = sql.raw(target.ftsTable);
    hits = db.all(sql`
      SELECT ${target.id} AS id FROM ${fts}
      JOIN ${target.table} ON ${target.table}.rowid = ${fts}.rowid
      WHERE ${fts} MATCH ${words.map((w) => `"${w}"*`).join(" ")} AND ${target.businessId} = ${businessId}
      ORDER BY bm25(${fts}, 10.0, 5.0, 1.0, 1.0), ${target.name}
      LIMIT ${limit}`);
  }
  if (hits.length) return hits.map((r) => r.id);

  const digits = phones ? nationalDigits(text.trim()) : null;
  const rows = await db
    .select({ id: target.id })
    .from(target.table)
    .where(and(eq(target.businessId, businessId), target.fallback(containsPattern(text.trim()), digits)))
    .orderBy(asc(target.name))
    .limit(limit);
  return rows.map((r) => r.id);
}

/** Item ids matching `text`, best first (name counts most, then SKU, then category and formula). */
export async function searchItemIds(db: DbClient, businessId: string, text: string, limit = 50): Promise<string[]> {
  return search(db, ITEMS, businessId, text, limit, false);
}

/** Party ids matching `text` (name, phone written any way, address), best first. */
export async function searchPartyIds(db: DbClient, businessId: string, text: string, limit = 50): Promise<string[]> {
  return search(db, PARTIES, businessId, text, limit, true);
}
