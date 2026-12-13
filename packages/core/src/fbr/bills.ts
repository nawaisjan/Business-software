import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { parties, sales, type DbClient } from "@business-suite/db";
import type { FbrStatus } from "@business-suite/types";
import { buildFbrInvoice, type FbrProblem } from "./payload";
import { fbrProblemText, loadFbrBill } from "./send";

/** Bills not yet with FBR: waiting (or being sent), refused, or not known (the owner checks FBR's portal). */
const OPEN: FbrStatus[] = ["pending", "sending", "failed", "unknown"];

/** A waiting bill older than this is late: FBR wants every bill within 24 hours. */
export const FBR_LATE_MS = 12 * 3_600_000;

export interface FbrBillRow {
  id: string;
  invoiceNumber: string;
  date: number;
  createdAt: number;
  partyName: string | null;
  total: number;
  fbrStatus: FbrStatus;
  fbrError: string | null;
}

export interface FbrBills {
  counts: { waiting: number; failed: number; unknown: number };
  /** Oldest first (closest to FBR's 24 hours), at most 500. */
  rows: FbrBillRow[];
}

/** Reports → FBR bills: every live bill FBR doesn't have yet. */
export async function listFbrBills(db: DbClient, businessId: string): Promise<FbrBills> {
  const where = and(eq(sales.businessId, businessId), inArray(sales.fbrStatus, OPEN), isNull(sales.voidedAt));
  const counted = await db
    .select({ status: sales.fbrStatus, count: sql<number>`COUNT(*)` })
    .from(sales)
    .where(where)
    .groupBy(sales.fbrStatus);
  const count = (...s: FbrStatus[]) => counted.filter((c) => s.includes(c.status!)).reduce((n, c) => n + Number(c.count), 0);
  const rows = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      createdAt: sales.createdAt,
      partyName: parties.name,
      total: sales.total,
      fbrStatus: sales.fbrStatus,
      fbrError: sales.fbrError,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(where)
    .orderBy(asc(sales.createdAt), asc(sales.id))
    .limit(500);
  return {
    counts: { waiting: count("pending", "sending"), failed: count("failed"), unknown: count("unknown") },
    rows: rows as FbrBillRow[],
  };
}

/** The bell: waiting bills past FBR_LATE_MS, and bills that need the owner (refused or not known). */
export async function countFbrAlerts(
  db: DbClient,
  businessId: string,
  asOf: number,
): Promise<{ late: number; problems: number }> {
  const live = and(eq(sales.businessId, businessId), isNull(sales.voidedAt));
  const [late] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(sales)
    .where(and(live, inArray(sales.fbrStatus, ["pending", "sending"]), lt(sales.createdAt, asOf - FBR_LATE_MS)));
  const [problems] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(sales)
    .where(and(live, inArray(sales.fbrStatus, ["failed", "unknown"])));
  return { late: Number(late?.count ?? 0), problems: Number(problems?.count ?? 0) };
}

export type FbrBillProblem = FbrProblem & { text: string; itemId?: string; partyId?: string };

/** What stops this bill going to FBR with today's details (fixes show up at once); empty = nothing on our side. */
export async function getFbrBillProblems(db: DbClient, businessId: string, saleId: string): Promise<FbrBillProblem[]> {
  const bill = await loadFbrBill(db, businessId, saleId);
  if (!bill) throw new Error("Sale not found.");
  const [sale] = await db.select({ partyId: sales.partyId }).from(sales).where(eq(sales.id, saleId));
  return buildFbrInvoice(bill, { env: "live" }).problems.map((p) => ({
    ...p,
    text: fbrProblemText(p),
    ...("line" in p ? { itemId: bill.lines[p.line]?.itemId } : {}),
    ...(p.code === "buyerTaxId" && sale?.partyId ? { partyId: sale.partyId } : {}),
  }));
}
