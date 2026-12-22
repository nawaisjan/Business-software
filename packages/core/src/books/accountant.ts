import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { recordDeletion } from "../deletions/deletions";
import {
  businesses,
  journalEntries,
  journalLines,
  ledgerAccounts,
  manualJournals,
  type DbClient,
  type LedgerAccount,
  type ManualJournal,
} from "@business-suite/db";
import { now, toPaisa, type LedgerAccountRole } from "@business-suite/types";
import { insertRow, updateRow, withTransaction } from "../lib/db";
import { nextDocumentNumber } from "../numbering/next-document-number";
import { postJournal, reverseJournal } from "./post-journal";
import { checkPeriods, describeEntries, type EntryDescription, type Period } from "./statements";
import { entriesAfterClosing } from "./month-lock";
import {
  manualJournalSchema,
  saveLedgerAccountSchema,
  voidManualJournalSchema,
  type ManualJournalInput,
  type SaveLedgerAccountInput,
  type VoidManualJournalInput,
} from "../validation/books.schema";

/**
 * The accountant tools (plans/research/accounting.md, step 7): the chart of accounts, manual
 * entries, the general ledger and the journal. Off unless the owner switches them on.
 */

/**
 * Accounts other documents keep: cash and bank (Cash & Bank), customers and suppliers (khata),
 * customer advances and stock. A manual entry there would make the books disagree with them.
 */
export const KEPT_BY_DOCUMENTS: readonly LedgerAccountRole[] = [
  "cash_bank",
  "receivable",
  "payable",
  "customer_credit",
  "inventory",
];

export interface ChartAccount {
  id: string;
  name: string;
  type: LedgerAccount["type"];
  role: LedgerAccount["role"];
  /** Paisa: + debit balance, − credit balance, everything to date. */
  balance: number;
  archived: boolean;
  /** Added by the owner (can be renamed and archived). */
  own: boolean;
  /** Can take a manual entry. */
  manual: boolean;
  /** Has any entries (its type can no longer change). */
  used: boolean;
}

/** Every account in the books with its balance, by type then name. */
export async function listChartOfAccounts(db: DbClient, businessId: string): Promise<ChartAccount[]> {
  const rows = await db
    .select({
      id: ledgerAccounts.id,
      name: ledgerAccounts.name,
      type: ledgerAccounts.type,
      role: ledgerAccounts.role,
      archivedAt: ledgerAccounts.archivedAt,
      balance: sql<number>`COALESCE(SUM(${journalLines.amount}), 0)`,
      lines: sql<number>`COUNT(${journalLines.id})`,
    })
    .from(ledgerAccounts)
    .leftJoin(journalLines, eq(journalLines.ledgerAccountId, ledgerAccounts.id))
    .where(eq(ledgerAccounts.businessId, businessId))
    .groupBy(ledgerAccounts.id, ledgerAccounts.name, ledgerAccounts.type, ledgerAccounts.role, ledgerAccounts.archivedAt)
    .orderBy(asc(ledgerAccounts.type), asc(ledgerAccounts.name), asc(ledgerAccounts.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    role: r.role,
    balance: Number(r.balance),
    archived: r.archivedAt != null,
    own: r.role == null,
    manual: r.archivedAt == null && !(r.role && KEPT_BY_DOCUMENTS.includes(r.role)),
    used: Number(r.lines) > 0,
  }));
}

async function findAccount(db: DbClient, businessId: string, id: string): Promise<ChartAccount> {
  const account = (await listChartOfAccounts(db, businessId)).find((a) => a.id === id);
  if (!account) throw new Error("Account not found.");
  return account;
}

/** Adds an account of the owner's, or renames one (its type changes only while it has no entries). */
export async function saveLedgerAccount(
  db: DbClient,
  businessId: string,
  rawInput: SaveLedgerAccountInput,
): Promise<LedgerAccount> {
  const input = saveLedgerAccountSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [clash] = await tx
      .select({ id: ledgerAccounts.id })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.businessId, businessId), sql`LOWER(${ledgerAccounts.name}) = ${input.name.toLowerCase()}`));
    if (clash && clash.id !== input.id) throw new Error(`There is already an account called "${input.name}".`);
    if (!input.id) return insertRow(tx, ledgerAccounts, { businessId, name: input.name, type: input.type, role: null });
    const account = await findAccount(tx, businessId, input.id);
    if (!account.own) throw new Error("The app's own accounts can't be changed.");
    if (account.used && input.type !== account.type)
      throw new Error("This account has entries, so its type can't change. Add a new account instead.");
    return (await updateRow(tx, ledgerAccounts, input.id, { name: input.name, type: input.type }))!;
  });
}

/** Archives an account of the owner's; only at a zero balance, so no money disappears from the reports' lists. */
export async function archiveLedgerAccount(db: DbClient, businessId: string, id: string): Promise<LedgerAccount> {
  return withTransaction(db, async (tx) => {
    const account = await findAccount(tx, businessId, id);
    if (!account.own) throw new Error("The app's own accounts can't be archived.");
    if (account.balance !== 0) throw new Error("Bring this account to zero with a manual entry before archiving it.");
    return (await updateRow(tx, ledgerAccounts, id, { archivedAt: Date.now() }))!;
  });
}

/** Brings an archived account of the owner's back (Xero "Restore"); its name was kept, so it can't clash. */
export async function restoreLedgerAccount(db: DbClient, businessId: string, id: string): Promise<LedgerAccount> {
  return withTransaction(db, async (tx) => {
    const account = await findAccount(tx, businessId, id);
    if (!account.own) throw new Error("The app's own accounts can't be archived.");
    if (!account.archived) throw new Error("This account is already in use.");
    return (await updateRow(tx, ledgerAccounts, id, { archivedAt: null }))!;
  });
}

async function assertToolsOn(db: DbClient, businessId: string) {
  const [business] = await db.select({ on: businesses.accountantTools }).from(businesses).where(eq(businesses.id, businessId));
  if (!business?.on) throw new Error("Accountant tools are off. The owner can switch them on in Settings → Books.");
}

/** Saves a manual entry and posts it (numbered JV-A-000001); refused in a closed month. */
export async function createManualJournal(
  db: DbClient,
  ctx: { businessId: string; createdBy?: string },
  rawInput: ManualJournalInput,
): Promise<ManualJournal> {
  const input = manualJournalSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    await assertToolsOn(tx, ctx.businessId);
    const chart = new Map((await listChartOfAccounts(tx, ctx.businessId)).map((a) => [a.id, a]));
    for (const line of input.lines) {
      const account = chart.get(line.ledgerAccountId);
      if (!account) throw new Error("Account not found.");
      if (account.archived) throw new Error(`"${account.name}" is archived.`);
      if (!account.manual)
        throw new Error(
          `"${account.name}" changes only through its own documents (sales, purchases, payments, Cash & Bank, stock).`,
        );
    }
    const journal = await insertRow(tx, manualJournals, {
      businessId: ctx.businessId,
      number: await nextDocumentNumber(tx, { businessId: ctx.businessId, docType: "manual_journal" }),
      date: input.date,
      note: input.note,
      createdBy: ctx.createdBy ?? null,
    });
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: input.date,
      refType: "manual_journal",
      refId: journal.id,
      memo: input.note,
      createdBy: ctx.createdBy,
      lines: input.lines.map((l) => ({
        account: { ledgerAccountId: l.ledgerAccountId },
        amount: toPaisa(l.debit) - toPaisa(l.credit),
      })),
    });
    return journal;
  });
}

/** Undoes a manual entry: its mirror is posted today (in the open month, as Xero and QuickBooks do), with who and why kept. */
export async function voidManualJournal(
  db: DbClient,
  ctx: { businessId: string; createdBy?: string },
  rawInput: VoidManualJournalInput,
): Promise<ManualJournal> {
  const input = voidManualJournalSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    await assertToolsOn(tx, ctx.businessId);
    const [journal] = await tx
      .select()
      .from(manualJournals)
      .where(and(eq(manualJournals.id, input.id), eq(manualJournals.businessId, ctx.businessId)));
    if (!journal) throw new Error("Entry not found.");
    if (journal.voidedAt != null) throw new Error("This entry was already undone.");
    const voidedAt = now();
    await reverseJournal(tx, {
      businessId: ctx.businessId,
      date: voidedAt,
      refTypes: ["manual_journal"],
      refId: journal.id,
      createdBy: ctx.createdBy,
    });
    // Who and why, for the owner's "Deleted and returned" report; the accountant writes the reason.
    await recordDeletion(tx, { businessId: ctx.businessId, userId: ctx.createdBy }, "manual_journal", journal.id, {
      reason: "other",
      note: input.reason,
    });
    return (await updateRow(tx, manualJournals, journal.id, { voidedAt, voidReason: input.reason }))!;
  });
}

export const LEDGER_LIMIT = 2000;

export interface GeneralLedgerLine extends Omit<EntryDescription, "undoes"> {
  id: string;
  entryId: string;
  date: number;
  /** Paisa: + debit, − credit. */
  amount: number;
  /** The balance after this line (+ debit, − credit). */
  balance: number;
  reversal: boolean;
}

/** One account's entries in a period, oldest first, with the balance before, after each line and at the end. */
export async function getGeneralLedger(
  db: DbClient,
  businessId: string,
  query: { ledgerAccountId: string } & Period,
): Promise<{ opening: number; closing: number; lines: GeneralLedgerLine[]; more: boolean }> {
  checkPeriods([query]);
  const own = and(eq(journalLines.businessId, businessId), eq(journalLines.ledgerAccountId, query.ledgerAccountId));
  const total = async (where: ReturnType<typeof and>) =>
    Number(
      (
        await db
          .select({ sum: sql<number>`COALESCE(SUM(${journalLines.amount}), 0)` })
          .from(journalLines)
          .where(where)
      )[0]?.sum ?? 0,
    );
  const opening = await total(and(own, lt(journalLines.date, query.start)));
  const closing = await total(and(own, lte(journalLines.date, query.end)));
  const picked = await db
    .select({
      id: journalLines.id,
      entryId: journalLines.entryId,
      date: journalLines.date,
      amount: journalLines.amount,
      reversesId: journalEntries.reversesId,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(own, gte(journalLines.date, query.start), lte(journalLines.date, query.end)))
    .orderBy(asc(journalLines.date), asc(journalEntries.createdAt), asc(journalLines.id))
    .limit(LEDGER_LIMIT + 1);
  const rows = picked.slice(0, LEDGER_LIMIT);
  const described = await describeEntries(db, businessId, [...new Set(rows.map((r) => r.entryId))]);
  let balance = opening;
  const lines = rows.map((r) => {
    const { undoes, ...e } = described.get(r.entryId)!;
    balance += r.amount;
    return {
      ...e,
      refType: undoes ?? e.refType,
      id: r.id,
      entryId: r.entryId,
      date: r.date,
      amount: r.amount,
      balance,
      reversal: r.reversesId != null,
    };
  });
  return { opening, closing, lines, more: picked.length > LEDGER_LIMIT };
}

export const JOURNAL_LIMIT = 500;

export interface JournalEntryView extends Omit<EntryDescription, "undoes"> {
  entryId: string;
  date: number;
  createdAt: number;
  reversal: boolean;
  /** A manual entry not undone yet (can be undone). */
  canUndo: boolean;
  lines: { ledgerAccountId: string; name: string; amount: number }[];
}

/** Entries with their lines, newest first: a period's, or those added to closed months after closing. */
export async function getJournal(
  db: DbClient,
  businessId: string,
  query: Period | { afterClosing: true },
): Promise<{ entries: JournalEntryView[]; more: boolean }> {
  let ids: string[];
  if ("afterClosing" in query) ids = await entriesAfterClosing(db, businessId);
  else {
    checkPeriods([query]);
    ids = (
      await db
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.businessId, businessId),
            gte(journalEntries.date, query.start),
            lte(journalEntries.date, query.end),
          ),
        )
        .orderBy(desc(journalEntries.date), desc(journalEntries.createdAt), desc(journalEntries.id))
        .limit(JOURNAL_LIMIT + 1)
    ).map((r) => r.id);
  }
  const more = ids.length > JOURNAL_LIMIT;
  ids = ids.slice(0, JOURNAL_LIMIT);
  const described = await describeEntries(db, businessId, ids);
  const heads = new Map<string, { date: number; createdAt: number; reversesId: string | null }>();
  const lines = new Map<string, JournalEntryView["lines"]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    for (const e of await db
      .select({
        id: journalEntries.id,
        date: journalEntries.date,
        createdAt: journalEntries.createdAt,
        reversesId: journalEntries.reversesId,
      })
      .from(journalEntries)
      .where(inArray(journalEntries.id, chunk)))
      heads.set(e.id, e);
    for (const l of await db
      .select({
        entryId: journalLines.entryId,
        ledgerAccountId: journalLines.ledgerAccountId,
        name: ledgerAccounts.name,
        amount: journalLines.amount,
      })
      .from(journalLines)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
      .where(inArray(journalLines.entryId, chunk))
      .orderBy(asc(journalLines.position)))
      (lines.get(l.entryId) ?? lines.set(l.entryId, []).get(l.entryId)!).push({
        ledgerAccountId: l.ledgerAccountId,
        name: l.name,
        amount: l.amount,
      });
  }
  const manualIds = [
    ...new Set([...described.values()].filter((e) => e.refType === "manual_journal" && e.refId).map((e) => e.refId!)),
  ];
  const openManual = new Set<string>();
  for (let i = 0; i < manualIds.length; i += 500)
    for (const j of await db
      .select({ id: manualJournals.id })
      .from(manualJournals)
      .where(
        and(
          eq(manualJournals.businessId, businessId),
          inArray(manualJournals.id, manualIds.slice(i, i + 500)),
          isNull(manualJournals.voidedAt),
        ),
      ))
      openManual.add(j.id);
  return {
    more,
    entries: ids.map((id) => {
      const { undoes, ...e } = described.get(id)!;
      const head = heads.get(id)!;
      return {
        ...e,
        refType: undoes ?? e.refType,
        entryId: id,
        date: head.date,
        createdAt: head.createdAt,
        reversal: head.reversesId != null,
        canUndo: e.refType === "manual_journal" && !!e.refId && openManual.has(e.refId),
        lines: lines.get(id) ?? [],
      };
    }),
  };
}
