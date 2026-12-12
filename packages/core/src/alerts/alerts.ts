import { and, eq, gte, isNotNull, lte, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { businesses, cheques, sales, users, type DbClient } from "@business-suite/db";
import { countIncomingTransfers } from "../inventory/stock-transfers";
import { updateRow } from "../lib/db";
import { getReorderList } from "../inventory/get-reorder-list";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import { alertSettingsSchema, ALERT_KINDS, type AlertKind, type AlertSettingsInput } from "../validation/alerts.schema";

/** Cheques counted as "due": pending ones dated up to a week ahead. */
export const CHEQUES_DUE_DAYS = 7;

/** Pending cheques (in or out) dated up to a week after `asOf`. */
export async function getChequesDue(db: DbClient, businessId: string, asOf: number): Promise<{ count: number; amount: number }> {
  const [due] = await db
    .select({ count: sql<number>`COUNT(*)`, amount: sql<number>`COALESCE(SUM(${cheques.amount}), 0)` })
    .from(cheques)
    .where(
      and(
        eq(cheques.businessId, businessId),
        eq(cheques.status, "pending"),
        lte(cheques.chequeDate, asOf + CHEQUES_DUE_DAYS * 86_400_000),
      ),
    );
  return { count: Number(due?.count ?? 0), amount: Number(due?.amount ?? 0) };
}

/** How far back "bills deleted by staff" looks. */
export const DELETED_BILLS_DAYS = 7;
const replacement = alias(sales, "replacement");

/**
 * Bills staff deleted in the last week (plans/research/bills.md "Deleted bills"): the owner's
 * check against a sale being made, paid and then deleted. Not the owner's own deletes, not the
 * viewer's, and not an edit's old bill.
 */
export async function countBillsDeletedByStaff(db: DbClient, businessId: string, viewerId: string | null, asOf: number) {
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.voidedBy))
    .where(
      and(
        eq(sales.businessId, businessId),
        isNotNull(sales.voidedAt),
        gte(sales.voidedAt, asOf - DELETED_BILLS_DAYS * 86_400_000),
        ne(users.role, "owner"),
        viewerId ? ne(sales.voidedBy, viewerId) : undefined,
        notExists(db.select({ id: replacement.id }).from(replacement).where(eq(replacement.replacesSaleId, sales.id))),
      ),
    );
  return Number(row?.count ?? 0);
}

/** What needs attention now (plans/research/notifications.md); only the kinds asked for, each absent when all is well. */
export interface Alerts {
  lowStock?: { count: number; out: number };
  overdue?: { customers: number; amount: number };
  cheques?: { count: number; amount: number };
  /** Stock transfers on their way to this branch. */
  transfers?: { count: number };
  /** Bills staff deleted this week. */
  deletedBills?: { count: number };
}

/** Worked out live from the reports behind each, so an alert goes away once it is dealt with. */
export async function getAlerts(
  db: DbClient,
  businessId: string,
  kinds: AlertKind[],
  asOf = Date.now(),
  branchId: string | null = null,
  viewerId: string | null = null,
): Promise<Alerts> {
  const alerts: Alerts = {};
  if (kinds.includes("low_stock")) {
    const rows = await getReorderList(db, businessId, asOf);
    if (rows.length > 0) alerts.lowStock = { count: rows.length, out: rows.filter((r) => r.status === "out").length };
  }
  if (kinds.includes("overdue")) {
    const ageing = await getReceivablesAgeing(db, businessId, { asOf });
    const customers = ageing.rows.filter((r) => r.overdue > 0).length;
    if (customers > 0) alerts.overdue = { customers, amount: ageing.totals.overdue };
  }
  if (kinds.includes("cheques")) {
    const due = await getChequesDue(db, businessId, asOf);
    if (due.count > 0) alerts.cheques = due;
  }
  if (kinds.includes("transfers")) {
    const count = await countIncomingTransfers(db, businessId, branchId);
    if (count > 0) alerts.transfers = { count };
  }
  if (kinds.includes("deleted_bills")) {
    const count = await countBillsDeletedByStaff(db, businessId, viewerId, asOf);
    if (count > 0) alerts.deletedBills = { count };
  }
  return alerts;
}

/** Settings → Notifications: which types show (for everyone in the shop). */
export async function updateAlertSettings(
  db: DbClient,
  businessId: string,
  rawInput: AlertSettingsInput,
): Promise<BusinessProfile> {
  const { off } = alertSettingsSchema.parse(rawInput);
  const business = await updateRow(db, businesses, businessId, {
    alertsOff: ALERT_KINDS.filter((k) => off.includes(k)).join(","),
  });
  if (!business) throw new Error("Business not found");
  return toBusinessProfile(business);
}
