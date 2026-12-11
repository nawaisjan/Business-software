import { asc, desc, sql, type AnyColumn, type SQL } from "drizzle-orm";

/**
 * The LIKE escape character. Not backslash: MySQL treats it as an escape inside string literals
 * too, so `ESCAPE '\\'` means different things in SQLite and MariaDB; `!` reads the same in both.
 */
const ESCAPE = "!";

/** "contains `text`" for LIKE, with % and _ matched literally ("50%", "A_1"). */
export function containsPattern(text: string): string {
  return `%${text.replace(/[!%_]/g, (c) => `${ESCAPE}${c}`)}%`;
}

/** column LIKE pattern with the escape character above (works on SQLite and MariaDB). */
export function likeEscaped(column: AnyColumn, pattern: string) {
  return sql`${column} LIKE ${pattern} ESCAPE '!'`;
}

/** How a document list (sales, purchases) can be ordered. */
export type DocumentSort = "newest" | "oldest" | "amountDesc" | "amountAsc";

/**
 * ORDER BY for a document list. Ties (same date or amount) fall back to when it was saved, then its
 * number, in the same direction: ids are UUIDs, so MariaDB would otherwise return ties in any order.
 */
export function documentOrder(
  sortBy: DocumentSort | undefined,
  columns: { date: AnyColumn; total: AnyColumn; createdAt: AnyColumn; number: AnyColumn },
): SQL[] {
  const direction = sortBy === "oldest" || sortBy === "amountAsc" ? asc : desc;
  const first = sortBy === "amountDesc" || sortBy === "amountAsc" ? columns.total : columns.date;
  return [direction(first), direction(columns.createdAt), direction(columns.number)];
}
