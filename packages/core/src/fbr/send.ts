import { and, asc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { businesses, items, parties, saleItems, sales, taxTypes, units, type DbClient } from "@business-suite/db";
import type { FbrEnv, FbrStatus } from "@business-suite/types";
import { updateRow } from "../lib/db";
import {
  buildFbrInvoice,
  readFbrResponse,
  type FbrBill,
  type FbrInvoice,
  type FbrOutcome,
  type FbrParty,
  type FbrProblem,
} from "./payload";

/**
 * Sending bills to FBR (plans/research/fbr-integration.md "Flow"): saved first, sent after. Runs on the
 * server, which has the one fixed address FBR allows and each business's own key. Never sends a bill
 * twice: a bill that may have reached FBR without an answer becomes "unknown" for the owner to check.
 */

/** A call that got no HTTP answer. `maybeSent`: the request may have reached FBR (a timeout), so it must not be repeated. */
export class FbrNoAnswer extends Error {
  constructor(
    message: string,
    readonly maybeSent: boolean,
  ) {
    super(message);
  }
}

export type FbrStep = "validate" | "post";

/** What the server gives the sender: the keys, the calls to FBR, and the log of every call. */
export interface FbrSender {
  key(businessId: string, env: FbrEnv): Promise<string | null>;
  /** FBR's HTTP status and body; throws FbrNoAnswer when no answer came. */
  call(env: FbrEnv, step: FbrStep, invoice: FbrInvoice, key: string): Promise<{ status: number; body: string }>;
  log(entry: {
    businessId: string;
    saleId: string | null;
    env: FbrEnv;
    step: FbrStep;
    request: FbrInvoice;
    httpStatus: number | null;
    response: string | null;
    outcome: string;
  }): Promise<void>;
}

/** The shop as FBR's seller. */
export async function loadFbrSeller(db: DbClient, businessId: string): Promise<FbrParty> {
  const [shop] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (!shop) throw new Error("Business not found.");
  return { name: shop.name, taxId: shop.ntn, strn: shop.strn, province: shop.province, address: shop.address };
}

/** A bill as FBR needs it: the shop, the buyer and each line with its item's HS code, unit and tax type. */
export async function loadFbrBill(db: DbClient, businessId: string, saleId: string): Promise<FbrBill | null> {
  const [sale] = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.businessId, businessId)));
  if (!sale) return null;
  const seller = await loadFbrSeller(db, businessId);
  const [buyer] = sale.partyId ? await db.select().from(parties).where(eq(parties.id, sale.partyId)) : [];
  const defaultType = (
    await db
      .select()
      .from(taxTypes)
      .where(and(eq(taxTypes.businessId, businessId), eq(taxTypes.isDefault, true)))
  )[0];
  const lines = await db
    .select({ line: saleItems, item: items, unit: units, type: taxTypes })
    .from(saleItems)
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .leftJoin(units, eq(units.id, items.unitId))
    .leftJoin(taxTypes, eq(taxTypes.id, items.taxTypeId))
    .where(eq(saleItems.saleId, saleId))
    .orderBy(asc(saleItems.position));
  return {
    date: sale.date,
    seller,
    buyer: buyer
      ? { name: buyer.name, taxId: buyer.taxId, strn: buyer.strn, province: buyer.province, address: buyer.address }
      : null,
    lines: lines.map(({ line, item, unit, type }) => {
      // The item's tax type today, or the shop's default (as a bill picks it): FBR's names for the tax come from it.
      const fbr = type ?? defaultType;
      return {
        itemId: item.id,
        name: line.lineName ?? item.name,
        hsCode: item.hsnCode,
        uom: unit?.fbrUom ?? null,
        qty: line.qty,
        taxable: (line.amount ?? line.lineTotal - line.discount) - line.tax - line.furtherTax,
        tax: line.tax,
        furtherTax: line.furtherTax,
        discount: line.itemDiscount + line.discount,
        taxRate: line.taxRate,
        taxKind: line.taxKind,
        saleType: fbr?.fbrSaleType,
        sroScheduleNo: fbr?.fbrSroScheduleNo,
        sroItemSerialNo: fbr?.fbrSroItemSerialNo,
      };
    }),
  };
}

/** What to fix, in simple words (stored on the bill and shown to the owner). */
export function fbrProblemText(problem: FbrProblem): string {
  switch (problem.code) {
    case "sellerTaxId":
      return "Add your shop's NTN in Settings.";
    case "sellerProvince":
      return "Choose your shop's province in Settings → Sales tax.";
    case "notTaxBill":
      return "This bill has no sales tax, so it isn't sent to FBR.";
    case "buyerTaxId":
      return "This customer has an STRN: add their NTN or CNIC too.";
    case "hsCode":
      return `Add the HS code for ${problem.item} (like 1234.5678).`;
    case "saleTypeDetails":
      return `${problem.item}: its tax type needs FBR's schedule and serial number.`;
  }
}

/** One answer's effect on the bill. */
function settle(outcome: FbrOutcome, step: FbrStep): { status: FbrStatus; error: string | null; number?: string } {
  switch (outcome.kind) {
    case "accepted":
      if (step === "validate") return { status: "sending", error: null };
      return outcome.invoiceNumber
        ? { status: "sent", error: null, number: outcome.invoiceNumber }
        : { status: "unknown", error: "FBR took the bill but sent no number. Check it on FBR's portal." };
    case "refused":
      return { status: "failed", error: outcome.message };
    case "key":
      return { status: "failed", error: outcome.message };
    case "retry":
      return { status: "pending", error: outcome.message };
  }
}

/**
 * Sends one waiting bill: checks it, asks FBR to validate it, then posts it. Returns its new state.
 * Bills not waiting, or of a business not sending live, are left as they are.
 */
export async function sendFbrBill(
  db: DbClient,
  businessId: string,
  saleId: string,
  sender: FbrSender,
): Promise<FbrStatus | null> {
  const [sale] = await db
    .select({ status: sales.fbrStatus, voidedAt: sales.voidedAt })
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.businessId, businessId)));
  if (!sale || sale.status !== "pending") return sale?.status ?? null;
  const [shop] = await db.select({ mode: businesses.fbrMode }).from(businesses).where(eq(businesses.id, businessId));
  if (shop?.mode !== "live") return "pending";
  const save = (status: FbrStatus | null, error: string | null, number?: string) =>
    updateRow(db, sales, saleId, {
      fbrStatus: status,
      fbrError: error,
      ...(number ? { fbrInvoiceNo: number, fbrQrData: number, fbrSentAt: Date.now() } : {}),
    }).then((s) => s.fbrStatus);
  // Deleted before it went: FBR never had it.
  if (sale.voidedAt != null) return save(null, null);

  const bill = await loadFbrBill(db, businessId, saleId);
  const { invoice, problems } = buildFbrInvoice(bill!, { env: "live" });
  if (problems.length) return save("failed", problems.map(fbrProblemText).join("\n"));
  const key = await sender.key(businessId, "live");
  if (!key) return save("failed", "Add your FBR key in Settings → FBR.");

  await save("sending", null);
  for (const step of ["validate", "post"] as const) {
    let outcome: FbrOutcome;
    let httpStatus: number | null = null;
    let body: string | null = null;
    try {
      ({ status: httpStatus, body } = await sender.call("live", step, invoice, key));
      outcome = readFbrResponse(httpStatus, body);
    } catch (error) {
      if (!(error instanceof FbrNoAnswer)) throw error;
      // Checking creates nothing at FBR, so it can always be tried again; a post that may have arrived can't.
      const unknown = step === "post" && error.maybeSent;
      await sender.log({
        businessId,
        saleId,
        env: "live",
        step,
        request: invoice,
        httpStatus,
        response: error.message,
        outcome: unknown ? "unknown" : "retry",
      });
      return unknown
        ? save("unknown", "No answer from FBR after sending. Check FBR's portal before sending again.")
        : save("pending", `Couldn't reach FBR: ${error.message}`);
    }
    const result = settle(outcome, step);
    await sender.log({
      businessId,
      saleId,
      env: "live",
      step,
      request: invoice,
      httpStatus,
      response: body,
      outcome: outcome.kind,
    });
    if (result.status !== "sending") return save(result.status, result.error, result.number);
  }
  return save("unknown", "FBR's answer was not clear. Check FBR's portal.");
}

/** Waiting bills of businesses sending live, oldest first; one that just failed to reach FBR waits `retryAfterMs`. */
export async function pendingFbrBills(
  db: DbClient,
  options: { limit?: number; now?: number; retryAfterMs?: number } = {},
): Promise<{ businessId: string; saleId: string }[]> {
  const now = options.now ?? Date.now();
  const live = db.select({ id: businesses.id }).from(businesses).where(eq(businesses.fbrMode, "live"));
  return db
    .select({ businessId: sales.businessId, saleId: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.fbrStatus, "pending"),
        inArray(sales.businessId, live),
        or(isNull(sales.fbrError), lt(sales.updatedAt, now - (options.retryAfterMs ?? 5 * 60_000))),
      ),
    )
    .orderBy(asc(sales.createdAt), asc(sales.id))
    .limit(options.limit ?? 50);
}

/**
 * Bills left "sending" (the server stopped mid-send) may or may not have reached FBR: they become
 * "unknown" for the owner to check, never sent again on their own.
 */
export async function settleStuckFbrBills(db: DbClient, options: { now?: number; afterMs?: number } = {}): Promise<number> {
  const before = (options.now ?? Date.now()) - (options.afterMs ?? 10 * 60_000);
  const stuck = await db
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.fbrStatus, "sending"), lt(sales.updatedAt, before)));
  for (const { id } of stuck)
    await updateRow(db, sales, id, {
      fbrStatus: "unknown",
      fbrError: "Sending stopped before FBR answered. Check FBR's portal before sending again.",
    });
  return stuck.length;
}

/** Sends every waiting bill (one at a time, oldest first). One bill's trouble never stops the others. */
export async function sendPendingFbrBills(
  db: DbClient,
  sender: FbrSender,
  options?: Parameters<typeof pendingFbrBills>[1],
): Promise<Partial<Record<FbrStatus | "error", number>>> {
  const counts: Partial<Record<FbrStatus | "error", number>> = {};
  await settleStuckFbrBills(db, { now: options?.now });
  for (const { businessId, saleId } of await pendingFbrBills(db, options)) {
    const status = await sendFbrBill(db, businessId, saleId, sender).catch(() => "error" as const);
    const key = status ?? "error";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
