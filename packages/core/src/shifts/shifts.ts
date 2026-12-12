import { and, desc, eq, gte, isNotNull, isNull, lte, notInArray, sql, asc } from "drizzle-orm";
import {
  shifts,
  accounts,
  accountLedger,
  sales,
  saleReturns,
  currentDeviceCode,
  type DbClient,
  type Shift,
} from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { accountBalanceInTx } from "../accounts/get-account-balance";
import { resolveAccount } from "../lib/owned";
import { openShiftSchema, closeShiftSchema, type OpenShiftInput, type CloseShiftInput } from "../validation/shift.schema";
import { postJournal } from "../books/post-journal";
import { withTransaction, insertRow, type Db } from "../lib/db";

export interface ShiftContext {
  businessId: string;
  cashAccountId: string;
  userId?: string;
  userName?: string;
}

/** The books: a counted cash difference is cash over (income side) or short (a cost). */
function postCashDifference(tx: Db, businessId: string, refType: string, shiftId: string, date: number) {
  return postJournal(tx, {
    businessId,
    date,
    refType,
    refId: shiftId,
    fromLedgers: [{ refType, refIds: [shiftId] }],
    balanceTo: "cash_over_short",
  });
}

/** Cash adjustments made by the shift itself; never part of "what happened in the shift". */
const SHIFT_ADJUSTMENTS = ["shift_open", "shift_close"];

/** The open shift on the till the call comes from (the writer context), or null. */
export async function getCurrentShift(db: Db, businessId: string): Promise<Shift | null> {
  const deviceCode = currentDeviceCode();
  return (
    (
      await db
        .select()
        .from(shifts)
        .where(and(eq(shifts.businessId, businessId), eq(shifts.deviceCode, deviceCode), isNull(shifts.closedAt)))
    )[0] ?? null
  );
}

/**
 * Starts a shift with the counted float (rupees). If it differs from the books, the
 * difference is posted as a cash adjustment so Cash In Hand matches the drawer.
 */
export async function openShift(db: DbClient, ctx: ShiftContext, rawInput: OpenShiftInput): Promise<Shift> {
  const input = openShiftSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    if (await getCurrentShift(tx, ctx.businessId)) throw new Error("A shift is already open on this till. Close it first.");
    await resolveAccount(tx, ctx.businessId, ctx.cashAccountId, undefined);

    const counted = toPaisa(input.openingCounted);
    const expected = await accountBalanceInTx(tx, { businessId: ctx.businessId, accountId: ctx.cashAccountId });
    const openedAt = Date.now();
    const shift = await insertRow(tx, shifts, {
      businessId: ctx.businessId,
      deviceCode: currentDeviceCode(),
      cashAccountId: ctx.cashAccountId,
      openedBy: ctx.userId,
      openedByName: ctx.userName,
      openedAt,
      openingCounted: counted,
      openingExpected: expected,
    });
    if (counted !== expected) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: ctx.cashAccountId,
        amountDelta: counted - expected,
        reason: "Cash difference at shift open",
        refType: "shift_open",
        refId: shift.id,
        createdAt: openedAt,
      });
      await postCashDifference(tx, ctx.businessId, "shift_open", shift.id, openedAt);
    }
    return shift;
  });
}

export interface ShiftReport {
  shift: Shift;
  /** True while the shift is open (an X report). */
  isOpen: boolean;
  sales: { count: number; gross: number; returns: number; net: number; voided: number };
  /** Money received on sales, per account (cash, bank, wallets). */
  receivedByAccount: { accountName: string; amount: number }[];
  /** Every cash-drawer movement in the shift, by kind (ledger refType). */
  cashMovements: { kind: string; amount: number }[];
  /** Opening count + all cash movements (paisa). */
  expectedCash: number;
}

/** What a screen receives: expectedCash is null while hidden for a blind count. */
export type ShiftReportView = Omit<ShiftReport, "expectedCash"> & { expectedCash: number | null };

/**
 * Blind count: while a shift is open, people without report access don't see what the
 * drawer should hold (or the movements that add up to it), so the count can't be fitted.
 */
export function withoutExpectedCash(report: ShiftReport): ShiftReportView {
  return report.isOpen ? { ...report, expectedCash: null, cashMovements: [] } : report;
}

/** X report while open (live), Z report once closed (same breakdown, stored close figures). */
export async function getShiftReport(db: Db, businessId: string, shiftId: string): Promise<ShiftReport> {
  const shift = (
    await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.id, shiftId), eq(shifts.businessId, businessId)))
  )[0];
  if (!shift) throw new Error("Shift not found.");
  const start = shift.openedAt;
  const end = shift.closedAt ?? Date.now();
  const inWindow = (col: typeof accountLedger.createdAt) => and(gte(col, start), lte(col, end));

  const cashMovements = (
    await db
      .select({ kind: accountLedger.refType, amount: sql<number>`SUM(${accountLedger.amountDelta})` })
      .from(accountLedger)
      .where(
        and(
          eq(accountLedger.businessId, businessId),
          eq(accountLedger.accountId, shift.cashAccountId),
          inWindow(accountLedger.createdAt),
          notInArray(accountLedger.refType, SHIFT_ADJUSTMENTS),
        ),
      )
      .groupBy(accountLedger.refType)
      .orderBy(asc(accountLedger.refType))
  ).map((r) => ({ kind: r.kind ?? "other", amount: r.amount }));

  const receivedByAccount = await db
    .select({ accountName: accounts.name, amount: sql<number>`SUM(${accountLedger.amountDelta})` })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .where(and(eq(accountLedger.businessId, businessId), eq(accountLedger.refType, "sale"), inWindow(accountLedger.createdAt)))
    .groupBy(accounts.name)
    .orderBy(asc(accounts.name));

  const sold = (
    await db
      .select({ count: sql<number>`COUNT(*)`, gross: sql<number>`COALESCE(SUM(${sales.total}), 0)` })
      .from(sales)
      .where(
        and(eq(sales.businessId, businessId), gte(sales.createdAt, start), lte(sales.createdAt, end), isNull(sales.voidedAt)),
      )
  )[0];
  const voided =
    (
      await db
        .select({ n: sql<number>`COUNT(*)` })
        .from(sales)
        .where(
          and(eq(sales.businessId, businessId), isNotNull(sales.voidedAt), gte(sales.voidedAt, start), lte(sales.voidedAt, end)),
        )
    )[0]?.n ?? 0;
  const returns =
    (
      await db
        .select({ sum: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)` })
        .from(saleReturns)
        .where(
          and(
            eq(saleReturns.businessId, businessId),
            gte(saleReturns.createdAt, start),
            lte(saleReturns.createdAt, end),
            isNull(saleReturns.voidedAt),
          ),
        )
    )[0]?.sum ?? 0;

  const gross = sold?.gross ?? 0;
  return {
    shift,
    isOpen: !shift.closedAt,
    sales: { count: sold?.count ?? 0, gross, returns, net: gross - returns, voided },
    receivedByAccount,
    cashMovements,
    expectedCash: shift.openingCounted + cashMovements.reduce((s, m) => s + m.amount, 0),
  };
}

/**
 * Closes a shift with a blind count (rupees): the expected amount is worked out only now,
 * the difference is posted as a cash adjustment, and the Z figures are stored once.
 */
export async function closeShift(
  db: DbClient,
  ctx: { businessId: string; userId?: string; userName?: string },
  rawInput: CloseShiftInput,
): Promise<ShiftReport> {
  const input = closeShiftSchema.parse(rawInput);
  await withTransaction(db, async (tx) => {
    const shift = (
      await tx
        .select()
        .from(shifts)
        .where(and(eq(shifts.id, input.shiftId), eq(shifts.businessId, ctx.businessId)))
    )[0];
    if (!shift) throw new Error("Shift not found.");
    if (shift.closedAt) throw new Error("This shift is already closed.");
    const closedAt = Date.now();
    const report = await getShiftReport(tx, ctx.businessId, shift.id);
    const counted = toPaisa(input.closingCounted);
    const difference = counted - report.expectedCash;
    if (difference !== 0) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: shift.cashAccountId,
        amountDelta: difference,
        reason: difference < 0 ? "Cash short at shift close" : "Cash over at shift close",
        refType: "shift_close",
        refId: shift.id,
        createdAt: closedAt,
      });
      await postCashDifference(tx, ctx.businessId, "shift_close", shift.id, closedAt);
    }
    await tx
      .update(shifts)
      .set({
        closedAt,
        closedBy: ctx.userId,
        closedByName: ctx.userName,
        closingCounted: counted,
        closingExpected: report.expectedCash,
        difference,
        note: input.note || null,
      })
      .where(eq(shifts.id, shift.id));
  });
  return getShiftReport(db, ctx.businessId, input.shiftId);
}

/** Closed shifts, newest first (Z history); one branch's (its cash drawers') when given. */
export async function listShifts(db: DbClient, businessId: string, limit = 30, branchId?: string): Promise<Shift[]> {
  return await db
    .select()
    .from(shifts)
    .where(
      and(
        eq(shifts.businessId, businessId),
        isNotNull(shifts.closedAt),
        branchId
          ? sql`${shifts.cashAccountId} IN (SELECT ${accounts.id} FROM ${accounts} WHERE ${accounts.branchId} = ${branchId})`
          : undefined,
      ),
    )
    .orderBy(desc(shifts.closedAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}
