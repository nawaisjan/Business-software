import { and, eq, sql } from "drizzle-orm";
import { TEST_DB } from "./create-test-db";
import { journalEntries, journalLines, ledgerAccounts, type DbClient } from "@business-suite/db";

/** Each account's total (paisa, + debit) in the entries of one type for a document, and their dates. */
export async function booked(db: DbClient, refType: string, refId: string) {
  const rows = await db
    .select({ name: ledgerAccounts.name, amount: journalLines.amount, date: journalLines.date })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(and(eq(journalEntries.refType, refType), eq(journalEntries.refId, refId)));
  const byAccount: Record<string, number> = {};
  for (const r of rows) byAccount[r.name] = (byAccount[r.name] ?? 0) + r.amount;
  return { byAccount, dates: [...new Set(rows.map((r) => r.date))] };
}

/**
 * Wipes the books (entries, lines, chart) as if the records had been saved before the books
 * existed: the starting point of the history rebuild. The sync guards that refuse deletes are
 * lifted for the wipe only.
 */
export async function forgetBooks(db: DbClient): Promise<void> {
  const tables = ["journal_lines", "journal_entries", "ledger_accounts"];
  if (TEST_DB === "mariadb") {
    const { dropMysqlSyncTriggers, installMysqlSyncTriggers } = await import("@business-suite/db/mysql");
    const mysql = db as unknown as Parameters<typeof dropMysqlSyncTriggers>[0];
    await dropMysqlSyncTriggers(mysql);
    for (const t of tables) await mysql.execute(sql.raw(`DELETE FROM ${t}`));
    await installMysqlSyncTriggers(mysql);
  } else {
    const { dropSyncTriggers, installSyncTriggers } = await import("@business-suite/db");
    const sqlite = (db as unknown as { $client: Parameters<typeof dropSyncTriggers>[0] }).$client;
    dropSyncTriggers(sqlite);
    for (const t of tables) sqlite.exec(`DELETE FROM ${t}`);
    installSyncTriggers(sqlite);
  }
}
