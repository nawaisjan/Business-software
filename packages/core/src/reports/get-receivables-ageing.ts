import { and, eq } from "drizzle-orm";
import { businesses, parties, type DbClient } from "@business-suite/db";
import { matchPartyBills } from "../ledger/bill-matching";
import { pendingChequesByParty } from "../ledger/cheques";
import { DAY } from "../lib/bill-date";
import { now } from "@business-suite/types";

/** Upper bounds (days) of the first three buckets; the fourth is everything older. */
export const AGEING_BUCKET_DAYS = [30, 60, 90] as const;

/** A customer is reminded at most once in this many days (plans/research/khata.md). */
export const REMINDER_GAP_DAYS = 7;

export interface AgeingRow {
  partyId: string;
  name: string;
  phone: string | null;
  address: string | null;
  /** What they owe now (paisa, > 0). */
  balance: number;
  /** 0–30, 31–60, 61–90, 90+ days (paisa). */
  buckets: [number, number, number, number];
  /** Owed longer than their credit days. */
  overdue: number;
  creditDays: number;
  creditLimit: number | null;
  /** When the oldest unpaid amount went on the khata. */
  oldestOpenAt: number;
  area: string | null;
  remindersOff: boolean;
  lastRemindedAt: number | null;
  /** Paisa in their cheques still waiting to clear. */
  pendingCheques: number;
  /**
   * On the "Reminders to send" list: something is overdue, they haven't opted out, their
   * waiting cheques don't already cover it, and they weren't reminded in the last week.
   */
  dueForReminder: boolean;
}

export interface ReceivablesAgeing {
  rows: AgeingRow[];
  totals: { balance: number; buckets: [number, number, number, number]; overdue: number };
  defaultCreditDays: number;
}

function bucketOf(days: number): 0 | 1 | 2 | 3 {
  const i = AGEING_BUCKET_DAYS.findIndex((limit) => days <= limit);
  return (i === -1 ? AGEING_BUCKET_DAYS.length : i) as 0 | 1 | 2 | 3;
}

/**
 * Who owes the shop, how old it is, and what's overdue. Only parties with a balance in our
 * favour appear; most overdue first. `partyId` narrows it to one party (party screen).
 */
export async function getReceivablesAgeing(
  db: DbClient,
  businessId: string,
  options: { partyId?: string; asOf?: number } = {},
): Promise<ReceivablesAgeing> {
  const asOf = options.asOf ?? now();
  const defaultCreditDays =
    (await db.select({ days: businesses.defaultCreditDays }).from(businesses).where(eq(businesses.id, businessId)))[0]?.days ??
    30;

  // What's still owed, bill by bill, after links and oldest-first matching.
  const matched = await matchPartyBills(db, businessId, { partyIds: options.partyId ? [options.partyId] : undefined });

  const partyRows = await db
    .select({
      id: parties.id,
      name: parties.name,
      phone: parties.phone,
      address: parties.address,
      creditDays: parties.creditDays,
      creditLimit: parties.creditLimit,
      area: parties.area,
      remindersOff: parties.remindersOff,
      lastRemindedAt: parties.lastRemindedAt,
    })
    .from(parties)
    .where(and(eq(parties.businessId, businessId), options.partyId ? eq(parties.id, options.partyId) : undefined));
  const pending = await pendingChequesByParty(db, businessId);

  const rows: AgeingRow[] = [];
  for (const p of partyRows) {
    const open = [...(matched.get(p.id)?.items.values() ?? [])].filter((i) => i.open > 0).sort((a, b) => a.at - b.at);
    if (open.length === 0) continue;
    const creditDays = p.creditDays ?? defaultCreditDays;
    const buckets: AgeingRow["buckets"] = [0, 0, 0, 0];
    let overdue = 0;
    for (const o of open) {
      const days = Math.floor((asOf - o.at) / DAY);
      buckets[bucketOf(days)] += o.open;
      // Overdue from the day after it was due: the bill's due date, else its credit days.
      const dueAt = o.dueAt ?? o.at + creditDays * DAY;
      if (Math.floor((asOf - dueAt) / DAY) > 0) overdue += o.open;
    }
    const balance = open.reduce((s, o) => s + o.open, 0);
    const pendingCheques = pending.get(p.id) ?? 0;
    rows.push({
      partyId: p.id,
      name: p.name,
      phone: p.phone,
      address: p.address,
      balance,
      buckets,
      overdue,
      creditDays,
      creditLimit: p.creditLimit,
      oldestOpenAt: open[0]!.at,
      area: p.area,
      remindersOff: p.remindersOff,
      lastRemindedAt: p.lastRemindedAt,
      pendingCheques,
      dueForReminder:
        overdue > 0 &&
        !p.remindersOff &&
        pendingCheques < balance &&
        (p.lastRemindedAt == null || asOf - p.lastRemindedAt >= REMINDER_GAP_DAYS * DAY),
    });
  }
  rows.sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);

  const totals = rows.reduce<ReceivablesAgeing["totals"]>(
    (t, r) => ({
      balance: t.balance + r.balance,
      overdue: t.overdue + r.overdue,
      buckets: t.buckets.map((v, i) => v + r.buckets[i]!) as AgeingRow["buckets"],
    }),
    { balance: 0, buckets: [0, 0, 0, 0], overdue: 0 },
  );
  return { rows, totals, defaultCreditDays };
}
