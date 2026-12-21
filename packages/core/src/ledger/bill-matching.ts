import { and, eq, inArray, isNotNull, isNull, sql, type AnyColumn } from "drizzle-orm";
import { ledgerEvents, paymentLinks, purchaseReturns, purchases, saleReturns, sales } from "@business-suite/db";
import { formatMoney, type PaymentStatus } from "@business-suite/types";
import type { Db } from "../lib/db";

/**
 * Which money settles which bill (plans/research/bill-payments.md). One rule for every screen,
 * so bill statuses, "Still to collect", the khata and ageing always agree:
 * 1. Each bill keeps what was paid, returned or voided on it.
 * 2. Money linked to a bill (payment_links) settles that bill.
 * 3. Everything still open settles oldest first: money the party paid clears their oldest
 *    bills, an advance clears the next bill, and a purchase nets against a sale for a party
 *    who is both customer and supplier, just as their khata balance does.
 * Worked out when read, so it holds offline and after sync with nothing stored to go stale.
 */

/** A bill or a khata entry, in khata signs (+ they owe us, − we owe them). */
export interface MatchItem {
  key: string;
  at: number;
  amount: number;
}

/** `amount` of `from` (a payment) is meant for `to` (a bill). */
export interface MatchLink {
  from: string;
  to: string;
  amount: number;
}

/** `amount` of one item settled the other (always paisa > 0). */
export interface Settlement {
  from: string;
  to: string;
  amount: number;
  /** The user linked it, rather than it settling oldest first. */
  linked: boolean;
}

/** What's still open of every item once links and then oldest-first matching have run. */
export function matchOpenAmounts(items: MatchItem[], links: MatchLink[]) {
  const open = new Map(items.map((i) => [i.key, i.amount]));
  const settlements: Settlement[] = [];
  const settle = (from: string, to: string, max: number, linked: boolean) => {
    const a = open.get(from) ?? 0;
    const b = open.get(to) ?? 0;
    if (Math.sign(a) * Math.sign(b) !== -1) return;
    const used = Math.min(max, Math.abs(a), Math.abs(b));
    if (used <= 0) return;
    open.set(from, a - Math.sign(a) * used);
    open.set(to, b - Math.sign(b) * used);
    settlements.push({ from, to, amount: used, linked });
  };

  for (const l of links) settle(l.from, l.to, l.amount, true);

  // Oldest first, settling as we go: an advance paid before a bill covers that bill.
  const waiting = { owed: [] as string[], credit: [] as string[] };
  for (const item of [...items].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    const other = (open.get(item.key) ?? 0) > 0 ? waiting.credit : waiting.owed;
    while (open.get(item.key) !== 0 && other.length > 0) {
      settle(item.key, other[0]!, Infinity, false);
      if (open.get(other[0]!) === 0) other.shift();
    }
    const left = open.get(item.key) ?? 0;
    if (left > 0) waiting.owed.push(item.key);
    else if (left < 0) waiting.credit.push(item.key);
  }
  return { open, settlements };
}

export type MatchedKind = "sale" | "purchase" | "entry";

export interface MatchedItem {
  key: string;
  kind: MatchedKind;
  /** The sale, the purchase, or the khata entry. */
  id: string;
  /** The bill's date, or when the entry went on the khata. */
  at: number;
  /** A sale's own due date. */
  dueAt: number | null;
  /** Khata signs: the bill or entry net of everything on it (payments, returns, voids). */
  amount: number;
  /** What's still open after matching, in the same signs. */
  open: number;
}

export interface PartyMatching {
  items: Map<string, MatchedItem>;
  settlements: Settlement[];
}

export const billKey = (kind: "sale" | "purchase", id: string) => `${kind}:${id}`;

/** Paisa still owed on a bill, in the bill's own direction (> 0 = not yet settled). */
export function owedOnBill(item: MatchedItem | undefined): number {
  if (!item) return 0;
  return item.kind === "purchase" ? -item.open : item.open;
}

/** A bill's status from what's still owed on it and what it's worth after returns. */
export function billPaymentStatus(owed: number, worth: number): PaymentStatus {
  if (owed <= 0) return "paid";
  return owed >= worth ? "unpaid" : "partial";
}

/**
 * Matches the khata of these parties (all with a khata when `partyIds` is left out).
 * `excludeEntryId` leaves one payment out, to show the bills as they'd be without it (editing it).
 */
export async function matchPartyBills(
  db: Db,
  businessId: string,
  options: { partyIds?: string[]; excludeEntryId?: string } = {},
): Promise<Map<string, PartyMatching>> {
  const partyIds = options.partyIds && [...new Set(options.partyIds)];
  if (partyIds && partyIds.length === 0) return new Map();
  const scope = (t: { businessId: AnyColumn; partyId: AnyColumn }) =>
    and(eq(t.businessId, businessId), partyIds ? inArray(t.partyId, partyIds) : isNotNull(t.partyId));

  // One query at a time: this also runs inside a payment's transaction.
  const events = await db
    .select({
      id: ledgerEvents.id,
      partyId: ledgerEvents.partyId,
      amount: ledgerEvents.amountDelta,
      refType: ledgerEvents.refType,
      refId: ledgerEvents.refId,
      at: ledgerEvents.createdAt,
    })
    .from(ledgerEvents)
    .where(scope(ledgerEvents));
  const saleRows = await db
    .select({ id: sales.id, date: sales.date, dueDate: sales.dueDate, replaces: sales.replacesSaleId, voidedAt: sales.voidedAt })
    .from(sales)
    .where(scope(sales));
  const purchaseRows = await db.select({ id: purchases.id, date: purchases.date }).from(purchases).where(scope(purchases));
  const saleReturnRows = await db
    .select({ id: saleReturns.id, billId: saleReturns.saleId })
    .from(saleReturns)
    .where(scope(saleReturns));
  const purchaseReturnRows = await db
    .select({ id: purchaseReturns.id, billId: purchaseReturns.purchaseId })
    .from(purchaseReturns)
    .where(scope(purchaseReturns));
  const links = await db
    .select({
      id: paymentLinks.id,
      entryId: paymentLinks.entryId,
      saleId: paymentLinks.saleId,
      purchaseId: paymentLinks.purchaseId,
      amount: paymentLinks.amount,
      createdAt: paymentLinks.createdAt,
    })
    .from(paymentLinks)
    .where(scope(paymentLinks));

  const saleById = new Map(saleRows.map((s) => [s.id, s]));
  const purchaseDate = new Map(purchaseRows.map((p) => [p.id, p.date]));
  const returnSale = new Map(saleReturnRows.flatMap((r) => (r.billId ? [[r.id, r.billId] as const] : [])));
  const returnPurchase = new Map(purchaseReturnRows.flatMap((r) => (r.billId ? [[r.id, r.billId] as const] : [])));
  // An edited sale is voided and saved again: links to it follow to the corrected bill.
  // Edited on two devices offline, it has two corrected bills, and only one still stands.
  const replacements = new Map<string, string[]>();
  for (const s of saleRows) if (s.replaces) replacements.set(s.replaces, [...(replacements.get(s.replaces) ?? []), s.id]);
  const standingBill = (id: string, depth = 0): string | undefined => {
    if (!saleById.get(id)?.voidedAt) return id;
    if (depth === 20) return undefined;
    for (const next of replacements.get(id) ?? []) {
      const standing = standingBill(next, depth + 1);
      if (standing) return standing;
    }
    return undefined;
  };
  const eventById = new Map(events.map((e) => [e.id, e]));

  type Event = (typeof events)[number];
  const anchorOf = (e: Event, depth = 0): { kind: MatchedKind; id: string } => {
    const entry = { kind: "entry" as const, id: e.id };
    const ref = e.refId ?? "";
    switch (e.refType) {
      case "sale":
      case "purchase":
      case "payment":
        // The bill itself, paid at the sale or the purchase, or later on that one bill; else a khata entry.
        if (saleById.has(ref)) return { kind: "sale", id: ref };
        if (purchaseDate.has(ref)) return { kind: "purchase", id: ref };
        return entry;
      case "sale_return":
        // A return without its bill is credit on the khata, settled like a payment.
        return returnSale.has(ref) ? { kind: "sale", id: returnSale.get(ref)! } : entry;
      case "purchase_return":
        return returnPurchase.has(ref) ? { kind: "purchase", id: returnPurchase.get(ref)! } : entry;
      case "reversal":
      case "settlement_discount": {
        // A correction, or a payment's discount, belongs with what it corrects or discounts.
        const original = eventById.get(ref);
        return original && depth < 20 ? anchorOf(original, depth + 1) : entry;
      }
      default:
        return entry;
    }
  };

  const result = new Map<string, PartyMatching>();
  const itemsOf = (partyId: string) => {
    let m = result.get(partyId);
    if (!m) result.set(partyId, (m = { items: new Map(), settlements: [] }));
    return m.items;
  };
  const partyOfEntry = new Map<string, string>();
  for (const e of events) {
    const { kind, id } = anchorOf(e);
    if (kind === "entry" && id === options.excludeEntryId) continue;
    const key = `${kind}:${id}`;
    const items = itemsOf(e.partyId);
    const item = items.get(key);
    if (item) {
      item.amount += e.amount;
      continue;
    }
    const sale = kind === "sale" ? saleById.get(id) : undefined;
    const at = sale?.date ?? (kind === "purchase" ? purchaseDate.get(id) : undefined) ?? eventById.get(id)?.at ?? e.at;
    items.set(key, { key, kind, id, at, dueAt: sale?.dueDate ?? null, amount: e.amount, open: 0 });
    if (kind === "entry") partyOfEntry.set(id, e.partyId);
  }

  const linksByParty = new Map<string, MatchLink[]>();
  for (const l of [...links].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))) {
    const partyId = partyOfEntry.get(l.entryId);
    if (!partyId) continue;
    let to: string;
    if (l.saleId) {
      to = billKey("sale", standingBill(l.saleId) ?? l.saleId);
    } else if (l.purchaseId) to = billKey("purchase", l.purchaseId);
    else continue;
    const list = linksByParty.get(partyId) ?? [];
    list.push({ from: `entry:${l.entryId}`, to, amount: l.amount });
    linksByParty.set(partyId, list);
  }

  for (const [partyId, m] of result) {
    const { open, settlements } = matchOpenAmounts([...m.items.values()], linksByParty.get(partyId) ?? []);
    for (const item of m.items.values()) item.open = open.get(item.key) ?? 0;
    m.settlements = settlements;
  }
  return result;
}

export interface OpenBill {
  kind: "sale" | "purchase";
  id: string;
  /** The sale's invoice number, or the supplier's bill number when one was typed. */
  number: string | null;
  date: number;
  total: number;
  /** Paisa still owed on it, leaving out the payment being edited. */
  owed: number;
  /** Paisa the payment being edited links to it now. */
  linked: number;
}

/**
 * A party's bills still to settle, oldest first: what the "Choose bills" list in a payment shows.
 * With `entryId` (editing that payment) the bills are as they'd be without it, with its links.
 */
export async function getOpenBills(
  db: Db,
  businessId: string,
  input: { partyId: string; entryId?: string },
): Promise<OpenBill[]> {
  const matching = (await matchPartyBills(db, businessId, { partyIds: [input.partyId], excludeEntryId: input.entryId })).get(
    input.partyId,
  );
  const linkRows = input.entryId
    ? await db
        .select({ saleId: paymentLinks.saleId, purchaseId: paymentLinks.purchaseId, amount: paymentLinks.amount })
        .from(paymentLinks)
        .where(and(eq(paymentLinks.businessId, businessId), eq(paymentLinks.entryId, input.entryId)))
    : [];
  const linked = new Map<string, number>();
  for (const l of linkRows) {
    const key = l.saleId ? billKey("sale", l.saleId) : billKey("purchase", l.purchaseId!);
    linked.set(key, (linked.get(key) ?? 0) + l.amount);
  }

  const open = [...(matching?.items.values() ?? [])].filter((i) => i.kind !== "entry" && owedOnBill(i) > 0);
  const ids = (kind: string) => open.filter((i) => i.kind === kind).map((i) => i.id);
  const saleInfo = ids("sale").length
    ? await db
        .select({ id: sales.id, number: sales.invoiceNumber, total: sales.total })
        .from(sales)
        .where(and(eq(sales.businessId, businessId), inArray(sales.id, ids("sale"))))
    : [];
  const purchaseInfo = ids("purchase").length
    ? await db
        .select({ id: purchases.id, number: purchases.billNumber, total: purchases.total })
        .from(purchases)
        .where(and(eq(purchases.businessId, businessId), inArray(purchases.id, ids("purchase"))))
    : [];
  const info = new Map([
    ...saleInfo.map((s) => [billKey("sale", s.id), s] as const),
    ...purchaseInfo.map((p) => [billKey("purchase", p.id), p] as const),
  ]);

  return open
    .map((i) => ({
      kind: i.kind as OpenBill["kind"],
      id: i.id,
      number: info.get(i.key)?.number ?? null,
      date: i.at,
      total: info.get(i.key)?.total ?? 0,
      owed: owedOnBill(i),
      linked: Math.min(linked.get(i.key) ?? 0, owedOnBill(i)),
    }))
    .sort((a, b) => a.date - b.date || (a.number ?? "").localeCompare(b.number ?? ""));
}

/**
 * Saves which bills a khata payment is for, inside the payment's transaction, after its entry is
 * written. Each bill must be this party's, on the right side (sales for money in), and still owe
 * at least the amount; together the links can't be more than the payment (with its discount).
 */
export async function linkPaymentToBills(
  tx: Db,
  businessId: string,
  payment: { entryId: string; partyId: string; direction: "in" | "out"; amount: number },
  links: { billId: string; amount: number }[],
) {
  if (links.length === 0) return;
  const kind = payment.direction === "in" ? "sale" : "purchase";
  const items = (await matchPartyBills(tx, businessId, { partyIds: [payment.partyId], excludeEntryId: payment.entryId })).get(
    payment.partyId,
  )?.items;
  const seen = new Set<string>();
  let total = 0;
  for (const link of links) {
    if (seen.has(link.billId)) throw new Error("A bill is listed twice in this payment.");
    seen.add(link.billId);
    const item = items?.get(billKey(kind, link.billId));
    if (!item)
      throw new Error(
        kind === "sale" ? "That sale isn't one of this customer's bills." : "That purchase isn't one of this supplier's bills.",
      );
    if (link.amount > owedOnBill(item)) {
      throw new Error(`A bill can't be paid more than is still owed on it (${formatMoney(Math.max(0, owedOnBill(item)))}).`);
    }
    total += link.amount;
  }
  if (total > payment.amount) throw new Error(`The bills add up to more than this payment (${formatMoney(payment.amount)}).`);
  for (const link of links) {
    await tx.insert(paymentLinks).values({
      businessId,
      partyId: payment.partyId,
      entryId: payment.entryId,
      saleId: kind === "sale" ? link.billId : null,
      purchaseId: kind === "purchase" ? link.billId : null,
      amount: link.amount,
    });
  }
}

/** Khata money that settled a bill: a payment (linked, or oldest first) or the party's other bills. */
export interface KhataSettlement {
  /** When that money went on the khata. */
  at: number;
  amount: number;
  linked: boolean;
}

/** What's still owed on one customer's or supplier's bill, and the khata money that settled it. */
export async function getBillSettlement(
  db: Db,
  businessId: string,
  bill: { kind: "sale" | "purchase"; id: string; partyId: string },
): Promise<{ owed: number; fromKhata: KhataSettlement[] }> {
  const matching = (await matchPartyBills(db, businessId, { partyIds: [bill.partyId] })).get(bill.partyId);
  const key = billKey(bill.kind, bill.id);
  const item = matching?.items.get(key);
  // Only while the bill is owed: a bill overpaid by a return is itself credit settling others.
  const owes = !!item && (bill.kind === "sale" ? item.amount > 0 : item.amount < 0);
  const fromKhata = owes
    ? matching!.settlements
        .filter((s) => s.from === key || s.to === key)
        .map((s) => ({ at: matching!.items.get(s.from === key ? s.to : s.from)!.at, amount: s.amount, linked: s.linked }))
    : [];
  return { owed: owedOnBill(item), fromKhata };
}

/** A party bill's owed amount and what came back on returns (for its status); null for a walk-in or voided bill. */
export async function partyBillOwed(
  db: Db,
  businessId: string,
  bill: { kind: "sale" | "purchase"; id: string; partyId: string | null; voidedAt: number | null },
): Promise<{ owed: number; returned: number } | null> {
  if (!bill.partyId || bill.voidedAt) return null;
  const { owed } = await getBillSettlement(db, businessId, { kind: bill.kind, id: bill.id, partyId: bill.partyId });
  const returns = bill.kind === "sale" ? saleReturns : purchaseReturns;
  const billColumn = bill.kind === "sale" ? saleReturns.saleId : purchaseReturns.purchaseId;
  const [row] = await db
    .select({ returned: sql<number>`COALESCE(SUM(${returns.total}), 0)` })
    .from(returns)
    .where(and(eq(returns.businessId, businessId), eq(billColumn, bill.id), isNull(returns.voidedAt)));
  return { owed, returned: Number(row?.returned ?? 0) };
}
