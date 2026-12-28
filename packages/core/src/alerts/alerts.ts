import { and, eq, gte, isNotNull, lte, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { businesses, cheques, deletions, sales, users, type DbClient } from "@business-suite/db";
import { countFbrAlerts } from "../fbr/bills";
import { countIncomingTransfers } from "../inventory/stock-transfers";
import { updateRow } from "../lib/db";
import { getReorderList } from "../inventory/get-reorder-list";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";
import { getExpiryReport } from "../reports/get-expiry-report";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import { alertSettingsSchema, ALERT_KINDS, type AlertKind, type AlertSettingsInput } from "../validation/alerts.schema";
import { now } from "@business-suite/types";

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
export const DELETED_DAYS = 7;
const replacement = alias(sales, "replacement");

/**
 * Bills and entries staff deleted in the last week (plans/research/bills.md "Deleted bills"): the
 * owner's check against a sale or payment being made and then deleted. Not the owner's own deletes,
 * not the viewer's, and not an edit's old bill.
 */
export async function countDeletedByStaff(db: DbClient, businessId: string, viewerId: string | null, asOf: number) {
  const since = asOf - DELETED_DAYS * 86_400_000;
  const [bills] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.voidedBy))
    .where(
      and(
        eq(sales.businessId, businessId),
        isNotNull(sales.voidedAt),
        gte(sales.voidedAt, since),
        ne(users.role, "owner"),
        viewerId ? ne(sales.voidedBy, viewerId) : undefined,
        notExists(db.select({ id: replacement.id }).from(replacement).where(eq(replacement.replacesSaleId, sales.id))),
      ),
    );
  const [entries] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(deletions)
    .innerJoin(users, eq(users.id, deletions.deletedBy))
    .where(
      and(
        eq(deletions.businessId, businessId),
        gte(deletions.createdAt, since),
        ne(users.role, "owner"),
        viewerId ? ne(deletions.deletedBy, viewerId) : undefined,
      ),
    );
  return Number(bills?.count ?? 0) + Number(entries?.count ?? 0);
}

/** What needs attention now (plans/research/notifications.md); only the kinds asked for, each absent when all is well. */
export interface Alerts {
  lowStock?: { count: number; out: number };
  overdue?: { customers: number; amount: number };
  cheques?: { count: number; amount: number };
  /** Stock transfers on their way to this branch. */
  transfers?: { count: number };
  /** Bills and entries staff deleted this week. */
  deleted?: { count: number };
  /** Bills waiting for FBR over 12 hours, and bills FBR refused or didn't answer. */
  fbr?: { late: number; problems: number };
  /** Medicines with expired stock left, and with stock expiring within 90 days. */
  expiry?: { expired: number; soon: number };
}

/** Worked out live from the reports behind each, so an alert goes away once it is dealt with. */
export async function getAlerts(
  db: DbClient,
  businessId: string,
  kinds: AlertKind[],
  asOf = now(),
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
    const count = await countDeletedByStaff(db, businessId, viewerId, asOf);
    if (count > 0) alerts.deleted = { count };
  }
  if (kinds.includes("fbr")) {
    const fbr = await countFbrAlerts(db, businessId, asOf);
    if (fbr.late + fbr.problems > 0) alerts.fbr = fbr;
  }
  if (kinds.includes("expiry")) {
    const report = await getExpiryReport(db, { businessId, branchId, asOf });
    const items = (state: "expired" | "soon") => new Set(report.rows.filter((r) => r.state === state).map((r) => r.itemId)).size;
    if (report.rows.length > 0) alerts.expiry = { expired: items("expired"), soon: items("soon") };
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
