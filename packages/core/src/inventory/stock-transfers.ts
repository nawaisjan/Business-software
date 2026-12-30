import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { recordDeletion } from "../deletions/deletions";
import {
  branches,
  items,
  stockLedger,
  stockTransferItems,
  stockTransfers,
  warehouses,
  type DbClient,
  type StockTransfer,
} from "@business-suite/db";
import type { StockAdjustmentReason } from "@business-suite/types";
import { insertRow, updateRow, withTransaction, type Db } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { nextDocumentNumber } from "../numbering/next-document-number";
import { batchPartsOut, recordStockOut } from "./batches";
import { postJournal } from "../books/post-journal";
import { postStockAdjustment } from "../books/stock-adjustment";
import { PermissionDeniedError } from "../users/permissions";
import { searchItemIds } from "../search/full-text";
import { linePack } from "./item-packings";
import { markSoldAt } from "./item-branches";
import { checkStockFor, serviceItemIds } from "./service-items";
import {
  closeTransferSchema,
  createTransferSchema,
  listTransfersSchema,
  receiveTransferSchema,
  type CloseTransferInput,
  type CreateTransferInput,
  type ListTransfersInput,
  type ReceiveTransferInput,
} from "../validation/inventory.schema";
import { assertQtyFitsUnits } from "./qty-rules";
import { roundQty } from "./unit-decimals";

/**
 * Stock transfers (plans/research/branches.md, B3): a document (TR-A-000001) moving items from one
 * stock place to another. Inside one branch the stock moves at once. Between branches it first goes
 * into the business's transit place (in the business's stock, in neither branch's), and the
 * receiving branch takes it in, in one go or bit by bit, marking anything broken. Whatever never
 * arrives is sent back or written off as lost. Every movement is a stock_ledger row with refType
 * "stock_transfer" and refId = the transfer, so what each line has done is read from the ledger.
 * Moving stock carries no value (one average cost per item); only write-offs reach the books.
 */
const REF = "stock_transfer";

export interface TransferContext {
  businessId: string;
  userId?: string;
  userName?: string;
  /** The user's branch when they work at one branch only: they move only that branch's stock. */
  userBranchId?: string | null;
}

export interface TransferLine {
  itemId: string;
  name: string;
  unitName: string | null;
  unitFactor: number;
  sent: number;
  received: number;
  broken: number;
  returned: number;
  lost: number;
  /** Still on the way (in the transit place). */
  onTheWay: number;
}

export interface TransferView extends StockTransfer {
  fromName: string;
  toName: string;
  fromBranchName: string | null;
  toBranchName: string | null;
  /** Between two branches (goes through transit); otherwise it moved at once. */
  betweenBranches: boolean;
  lines: TransferLine[];
}

export interface TransferListRow extends Pick<
  StockTransfer,
  "id" | "number" | "date" | "status" | "note" | "sentByName" | "fromBranchId" | "toBranchId"
> {
  fromName: string;
  toName: string;
  fromBranchName: string | null;
  toBranchName: string | null;
  items: number;
  qty: number;
  /** Some of it has arrived while the rest is still on the way. */
  partlyReceived: boolean;
}

/** The business's one place for stock on the way between branches (made the first time it's needed). */
async function transitPlace(tx: Db, businessId: string): Promise<string> {
  const id = fixedId("warehouse", businessId, "transit");
  const [row] = await tx.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.id, id));
  if (!row) await tx.insert(warehouses).values({ id, businessId, branchId: null, name: "In transit", kind: "transit" });
  return id;
}

/** An open stock place (not the transit place) with its branch. */
async function openPlace(tx: Db, businessId: string, id: string) {
  const [place] = await tx
    .select({
      id: warehouses.id,
      name: warehouses.name,
      kind: warehouses.kind,
      branchId: warehouses.branchId,
      archivedAt: warehouses.archivedAt,
    })
    .from(warehouses)
    .where(and(eq(warehouses.id, id), eq(warehouses.businessId, businessId)));
  if (!place || place.kind === "transit") throw new Error("That stock place doesn't exist.");
  if (place.archivedAt != null) throw new Error(`${place.name} is closed. Reopen it in Settings → Branches first.`);
  return place;
}

function checkBranch(ctx: TransferContext, ...branchIds: (string | null)[]) {
  if (ctx.userBranchId && !branchIds.includes(ctx.userBranchId)) throw new PermissionDeniedError("allBranches");
}

/** Plain stock moves (no value): the same quantity leaves one place and arrives at another. */
async function move(
  tx: Db,
  t: Pick<StockTransfer, "id" | "businessId">,
  from: string,
  to: string,
  lines: { itemId: string; qty: number }[],
  date: number,
  note: string | null = null,
  /** Taking stock back: two devices taking the same quantity back offline make the same rows. */
  back = false,
) {
  for (const line of lines.filter((l) => l.qty > 0)) {
    // Batches travel with the stock: each batch's part leaves one place and arrives at the other.
    const parts = await batchPartsOut(tx, {
      businessId: t.businessId,
      warehouseId: from,
      itemId: line.itemId,
      qty: line.qty,
      at: date,
      anyBatch: true,
    });
    for (const part of parts) {
      // Rows without a batch keep their old fixed ids, so older tills taking the same stock back agree.
      const key = `${t.id}:${line.itemId}:%s:${part.qty}${part.batchId ? `:${part.batchId}` : ""}`;
      const id = (way: "out" | "in") => (back ? { id: fixedId("transfer-back", t.businessId, key.replace("%s", way)) } : {});
      const row = {
        businessId: t.businessId,
        itemId: line.itemId,
        batchId: part.batchId,
        refType: REF,
        refId: t.id,
        note,
        createdAt: date,
      };
      await insertRow(tx, stockLedger, { ...id("out"), ...row, warehouseId: from, changeQty: -part.qty, reason: "transfer_out" });
      await insertRow(tx, stockLedger, { ...id("in"), ...row, warehouseId: to, changeQty: part.qty, reason: "transfer_in" });
    }
  }
}

/** Writes off stock in transit (broken or lost on the way): out of stock, and into the books as a loss. */
async function writeOff(
  tx: Db,
  t: Pick<StockTransfer, "id" | "businessId">,
  place: string,
  lines: { itemId: string; qty: number }[],
  reason: StockAdjustmentReason,
  date: number,
  note: string | null,
) {
  for (const line of lines.filter((l) => l.qty > 0)) {
    const { entries } = await recordStockOut(tx, {
      businessId: t.businessId,
      warehouseId: place,
      itemId: line.itemId,
      changeQty: -line.qty,
      reason: "manual_adjustment",
      adjustmentReason: reason,
      refType: REF,
      refId: t.id,
      note,
      createdAt: date,
      at: date,
      anyBatch: true,
    });
    for (const entry of entries) await postStockAdjustment(tx, t.businessId, entry, date);
  }
}

async function findTransfer(tx: Db, businessId: string, id: string): Promise<StockTransfer> {
  const [t] = await tx
    .select()
    .from(stockTransfers)
    .where(and(eq(stockTransfers.id, id), eq(stockTransfers.businessId, businessId)));
  if (!t) throw new Error("That transfer doesn't exist.");
  return t;
}

/** What each line has done so far, read from the ledger. */
async function transferLines(tx: Db, t: StockTransfer): Promise<TransferLine[]> {
  const lines = await tx
    .select({
      itemId: stockTransferItems.itemId,
      name: items.name,
      unitName: stockTransferItems.unitName,
      unitFactor: stockTransferItems.unitFactor,
      sent: stockTransferItems.qty,
    })
    .from(stockTransferItems)
    .innerJoin(items, eq(items.id, stockTransferItems.itemId))
    .where(eq(stockTransferItems.transferId, t.id))
    .orderBy(stockTransferItems.position);
  const moves = await tx
    .select({
      itemId: stockLedger.itemId,
      warehouseId: stockLedger.warehouseId,
      reason: stockLedger.reason,
      adjustmentReason: stockLedger.adjustmentReason,
      changeQty: stockLedger.changeQty,
    })
    .from(stockLedger)
    .where(and(eq(stockLedger.businessId, t.businessId), eq(stockLedger.refType, REF), eq(stockLedger.refId, t.id)));
  return lines.map((line) => {
    // What came back is what the sending place is short of less than was sent.
    const view = { ...line, received: 0, broken: 0, returned: line.sent, lost: 0, onTheWay: 0 };
    for (const m of moves.filter((m) => m.itemId === line.itemId)) {
      if (m.reason === "manual_adjustment") {
        if (m.adjustmentReason === "lost") view.lost = roundQty(view.lost - m.changeQty);
        else view.broken = roundQty(view.broken - m.changeQty);
        view.onTheWay = roundQty(view.onTheWay + m.changeQty);
      } else if (m.warehouseId === t.toWarehouseId) view.received = roundQty(view.received + m.changeQty);
      else if (m.warehouseId !== t.fromWarehouseId) view.onTheWay = roundQty(view.onTheWay + m.changeQty);
      else view.returned = roundQty(view.returned + m.changeQty);
    }
    return view;
  });
}

async function placeNames(tx: Db, businessId: string) {
  const [places, shops] = await Promise.all([
    tx.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(eq(warehouses.businessId, businessId)),
    tx.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.businessId, businessId)),
  ]);
  const place = new Map(places.map((p) => [p.id, p.name]));
  const branch = new Map(shops.map((b) => [b.id, b.name]));
  return (t: Pick<StockTransfer, "fromWarehouseId" | "toWarehouseId" | "fromBranchId" | "toBranchId">) => ({
    fromName: place.get(t.fromWarehouseId) ?? "",
    toName: place.get(t.toWarehouseId) ?? "",
    fromBranchName: (t.fromBranchId && branch.get(t.fromBranchId)) || null,
    toBranchName: (t.toBranchId && branch.get(t.toBranchId)) || null,
  });
}

export async function getTransfer(db: DbClient, businessId: string, id: string): Promise<TransferView> {
  const t = await findTransfer(db, businessId, id);
  const names = await placeNames(db, businessId);
  return { ...t, ...names(t), betweenBranches: t.fromBranchId !== t.toBranchId, lines: await transferLines(db, t) };
}

/**
 * Sends stock. Inside one branch it arrives at once ("received"); between branches it goes on its
 * way ("in_transit") until the other branch takes it in.
 */
export async function createTransfer(db: DbClient, ctx: TransferContext, rawInput: CreateTransferInput): Promise<StockTransfer> {
  const input = createTransferSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    await assertQtyFitsUnits(tx, ctx.businessId, input.lines);
    const from = await openPlace(tx, ctx.businessId, input.fromWarehouseId);
    const to = await openPlace(tx, ctx.businessId, input.toWarehouseId);
    checkBranch(ctx, from.branchId);
    const itemIds = input.lines.map((l) => l.itemId);
    const known = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.businessId, ctx.businessId), inArray(items.id, itemIds)));
    if (known.length !== itemIds.length) throw new Error("An item on this transfer no longer exists. Pick it again.");
    const services = await serviceItemIds(tx, ctx.businessId, itemIds);
    if (services.size) {
      const [service] = await tx
        .select({ name: items.name })
        .from(items)
        .where(eq(items.id, [...services][0]!));
      throw new Error(`${service?.name} is a service: it has no stock to move.`);
    }
    await checkStockFor(tx, ctx.businessId, from, input.lines, "transfer");

    const betweenBranches = from.branchId !== to.branchId;
    const transfer = await insertRow(tx, stockTransfers, {
      businessId: ctx.businessId,
      number: await nextDocumentNumber(tx, { businessId: ctx.businessId, docType: "stock_transfer" }),
      date: input.date,
      fromWarehouseId: from.id,
      toWarehouseId: to.id,
      fromBranchId: from.branchId,
      toBranchId: to.branchId,
      status: betweenBranches ? "in_transit" : "received",
      note: input.note || null,
      sentBy: ctx.userId ?? null,
      sentByName: ctx.userName ?? null,
      closedAt: betweenBranches ? null : input.date,
    });
    for (const [position, line] of input.lines.entries()) {
      await tx.insert(stockTransferItems).values({
        transferId: transfer.id,
        position,
        itemId: line.itemId,
        qty: line.qty,
        ...(await linePack(tx, ctx.businessId, line.itemId, line.packingId)),
      });
    }
    const onArrival = betweenBranches ? await transitPlace(tx, ctx.businessId) : to.id;
    await move(tx, transfer, from.id, onArrival, input.lines, input.date);
    if (!betweenBranches) await markSoldAt(tx, ctx.businessId, to.id, itemIds);
    return transfer;
  });
}

/**
 * The receiving branch takes in what arrived (and marks what arrived broken). Can be done more than
 * once; once nothing is left on the way the transfer is "received".
 */
export async function receiveTransfer(db: DbClient, ctx: TransferContext, rawInput: ReceiveTransferInput): Promise<TransferView> {
  const input = receiveTransferSchema.parse(rawInput);
  await withTransaction(db, async (tx) => {
    await assertQtyFitsUnits(
      tx,
      ctx.businessId,
      input.lines.flatMap((l) => [
        { itemId: l.itemId, qty: l.received },
        { itemId: l.itemId, qty: l.broken },
      ]),
    );
    const t = await findTransfer(tx, ctx.businessId, input.id);
    checkBranch(ctx, t.toBranchId);
    if (t.status !== "in_transit") throw new Error(`${t.number} isn't on its way any more: nothing left to receive.`);
    const to = await openPlace(tx, ctx.businessId, t.toWarehouseId);
    const lines = await transferLines(tx, t);
    for (const got of input.lines) {
      const line = lines.find((l) => l.itemId === got.itemId);
      if (!line) throw new Error(`That item isn't on ${t.number}.`);
      if (roundQty(got.received + got.broken) > line.onTheWay) {
        throw new Error(
          `${line.name}: only ${line.onTheWay} still on the way, you entered ${roundQty(got.received + got.broken)}.`,
        );
      }
    }
    const transit = await transitPlace(tx, ctx.businessId);
    const received = input.lines.map((l) => ({ itemId: l.itemId, qty: l.received }));
    await move(tx, t, transit, to.id, received, input.date);
    const broken = input.lines.map((l) => ({ itemId: l.itemId, qty: l.broken }));
    await writeOff(tx, t, transit, broken, "damaged", input.date, `Broken on the way (${t.number})`);
    await markSoldAt(
      tx,
      ctx.businessId,
      to.id,
      received.filter((l) => l.qty > 0).map((l) => l.itemId),
    );
    const left = (await transferLines(tx, t)).some((l) => l.onTheWay > 0);
    if (!left) await updateRow(tx, stockTransfers, t.id, { status: "received", closedAt: input.date });
  });
  return getTransfer(db, ctx.businessId, input.id);
}

/**
 * Closes what is still on the way: sent back to where it came from, or written off as lost. A
 * transfer inside one branch has nothing on the way; "return" there takes the whole transfer back
 * (cancelled).
 */
export async function closeTransfer(db: DbClient, ctx: TransferContext, rawInput: CloseTransferInput): Promise<TransferView> {
  const input = closeTransferSchema.parse(rawInput);
  await withTransaction(db, async (tx) => {
    const t = await findTransfer(tx, ctx.businessId, input.id);
    checkBranch(ctx, t.fromBranchId, t.toBranchId);
    const lines = await transferLines(tx, t);
    const note = input.note || null;
    if (input.mode === "return" && !input.why) throw new Error("Say why you are taking it back.");
    // Who took it back and why, for the owner's report (once: a transfer is taken back only once).
    const keepWhy = () =>
      recordDeletion(tx, { businessId: ctx.businessId, userId: ctx.userId }, "stock_transfer", t.id, input.why!);

    if (t.fromBranchId === t.toBranchId) {
      if (t.status === "cancelled") throw new Error(`${t.number} has already been taken back.`);
      if (input.mode !== "return") throw new Error("Stock moved inside one branch can only be taken back.");
      const from = await openPlace(tx, ctx.businessId, t.fromWarehouseId);
      const to = await openPlace(tx, ctx.businessId, t.toWarehouseId);
      const back = lines.map((l) => ({ itemId: l.itemId, qty: l.received }));
      await checkStockFor(tx, ctx.businessId, to, back, "transfer");
      await move(tx, t, to.id, from.id, back, input.date, note, true);
      await keepWhy();
      await updateRow(tx, stockTransfers, t.id, { status: "cancelled", closedAt: input.date });
      return;
    }

    if (t.status !== "in_transit") throw new Error(`${t.number} isn't on its way any more: nothing left to close.`);
    const left = lines.map((l) => ({ itemId: l.itemId, qty: l.onTheWay }));
    const transit = await transitPlace(tx, ctx.businessId);
    if (input.mode === "return") {
      const from = await openPlace(tx, ctx.businessId, t.fromWarehouseId);
      await move(tx, t, transit, from.id, left, input.date, note, true);
      await keepWhy();
    } else {
      await writeOff(tx, t, transit, left, "lost", input.date, note ?? `Lost on the way (${t.number})`);
    }
    const anyArrived = lines.some((l) => l.received + l.broken > 0);
    await updateRow(tx, stockTransfers, t.id, { status: anyArrived ? "received" : "cancelled", closedAt: input.date });
  });
  return getTransfer(db, ctx.businessId, input.id);
}

/**
 * A transfer between branches received, sent back or written off on two devices while they were
 * offline: more has left the way than was sent. Takes the extra back until it adds up: stock
 * written off as lost first (someone has counted it), then what goes against the transfer's status
 * (the later change). Returns what was done, for the activity log; null when it already adds up.
 */
export async function settleTransfer(tx: Db, businessId: string, id: string): Promise<string | null> {
  const t = await findTransfer(tx, businessId, id);
  if (t.fromBranchId === t.toBranchId) return null;
  const transit = await transitPlace(tx, businessId);
  const now = Date.now();
  const note = "Also done on another device";
  const order =
    t.status === "cancelled"
      ? (["lost", "received", "broken", "returned"] as const)
      : (["lost", "returned", "received", "broken"] as const);
  let extra = false;
  for (const line of await transferLines(tx, t)) {
    let over = -line.onTheWay;
    for (const kind of order) {
      const qty = Math.min(over, line[kind]);
      if (qty <= 0) continue;
      const back = [{ itemId: line.itemId, qty }];
      if (kind === "received") await move(tx, t, t.toWarehouseId, transit, back, now, note);
      else if (kind === "returned") await move(tx, t, t.fromWarehouseId, transit, back, now, note);
      else await undoWriteOff(tx, t, transit, line.itemId, qty, kind === "lost" ? "lost" : "damaged", now, note);
      over -= qty;
      extra = true;
    }
  }
  const lines = await transferLines(tx, t);
  if (lines.every((l) => l.onTheWay <= 0)) {
    const status = lines.some((l) => l.received + l.broken > 0) ? "received" : "cancelled";
    if (status !== t.status) await updateRow(tx, stockTransfers, t.id, { status, closedAt: t.closedAt ?? now });
  }
  return extra ? `${t.number} was received or closed on two devices. Its stock is counted once.` : null;
}

/** Takes back part of what was written off on the way, at the value it was written off for. */
async function undoWriteOff(
  tx: Db,
  t: Pick<StockTransfer, "id" | "businessId">,
  place: string,
  itemId: string,
  qty: number,
  reason: StockAdjustmentReason,
  date: number,
  note: string,
) {
  // Back into the batches it was written off from, at the value it was written off at.
  const written = await tx
    .select({
      batchId: stockLedger.batchId,
      qty: sql<number>`ROUND(COALESCE(SUM(${stockLedger.changeQty}), 0), 3)`.mapWith(Number),
      value: sql<number>`COALESCE(SUM(${stockLedger.valueDelta}), 0)`.mapWith(Number),
    })
    .from(stockLedger)
    .where(
      and(
        eq(stockLedger.businessId, t.businessId),
        eq(stockLedger.refType, REF),
        eq(stockLedger.refId, t.id),
        eq(stockLedger.itemId, itemId),
        eq(stockLedger.adjustmentReason, reason),
      ),
    )
    .groupBy(stockLedger.batchId);
  if (!written.length) written.push({ batchId: null, qty: 0, value: 0 });
  const rowIds: string[] = [];
  let left = qty;
  for (const [i, w] of written.entries()) {
    const last = i === written.length - 1;
    const take = last ? left : Math.min(left, Math.max(0, -w.qty));
    if (take <= 0) continue;
    left = roundQty(left - take);
    const entry = await insertRow(tx, stockLedger, {
      businessId: t.businessId,
      warehouseId: place,
      itemId,
      batchId: w.batchId,
      changeQty: take,
      valueDelta: w.qty ? Math.round((w.value * take) / w.qty) : 0,
      reason: "manual_adjustment",
      adjustmentReason: reason,
      refType: REF,
      refId: t.id,
      note,
      createdAt: date,
    });
    rowIds.push(entry.id);
  }
  if (!rowIds.length) return;
  await postJournal(tx, {
    businessId: t.businessId,
    date,
    refType: "adjustment",
    refId: rowIds[0]!,
    fromLedgers: [{ rowIds }],
    // Off the loss it was booked as, not a gain.
    balanceTo: "stock_loss",
  });
}

/** Transfers, newest first, a page at a time. */
export async function listTransfers(
  db: DbClient,
  businessId: string,
  raw: ListTransfersInput,
): Promise<{ rows: TransferListRow[]; more: boolean }> {
  const input = listTransfersSchema.parse(raw);
  const conditions: SQL[] = [eq(stockTransfers.businessId, businessId)];
  if (input.start != null) conditions.push(gte(stockTransfers.date, input.start));
  if (input.end != null) conditions.push(lt(stockTransfers.date, input.end));
  if (input.view === "in_transit") conditions.push(eq(stockTransfers.status, "in_transit"));
  if (input.branchId && input.view === "incoming") conditions.push(eq(stockTransfers.toBranchId, input.branchId));
  if (input.branchId && input.view === "outgoing") conditions.push(eq(stockTransfers.fromBranchId, input.branchId));
  if (input.search) {
    const itemIds = await searchItemIds(db, businessId, input.search, 500);
    const byNumber = sql`LOWER(${stockTransfers.number}) LIKE ${`%${input.search.toLowerCase()}%`}`;
    conditions.push(
      itemIds.length
        ? sql`(${byNumber} OR ${stockTransfers.id} IN (SELECT ${stockTransferItems.transferId} FROM ${stockTransferItems} WHERE ${inArray(stockTransferItems.itemId, itemIds)}))`
        : byNumber,
    );
  }
  const found = await db
    .select({
      id: stockTransfers.id,
      number: stockTransfers.number,
      date: stockTransfers.date,
      status: stockTransfers.status,
      note: stockTransfers.note,
      sentByName: stockTransfers.sentByName,
      fromWarehouseId: stockTransfers.fromWarehouseId,
      toWarehouseId: stockTransfers.toWarehouseId,
      fromBranchId: stockTransfers.fromBranchId,
      toBranchId: stockTransfers.toBranchId,
    })
    .from(stockTransfers)
    .where(and(...conditions))
    .orderBy(desc(stockTransfers.date), desc(stockTransfers.id))
    .limit(input.limit + 1)
    .offset(input.offset);
  const page = found.slice(0, input.limit);
  const ids = page.map((t) => t.id);
  const totals = new Map(
    ids.length
      ? (
          await db
            .select({
              id: stockTransferItems.transferId,
              items: sql<number>`COUNT(*)`,
              qty: sql<number>`ROUND(COALESCE(SUM(${stockTransferItems.qty}), 0), 3)`,
            })
            .from(stockTransferItems)
            .where(inArray(stockTransferItems.transferId, ids))
            .groupBy(stockTransferItems.transferId)
        ).map((r) => [r.id, { items: Number(r.items), qty: Number(r.qty) }])
      : [],
  );
  const inTransit = page.filter((t) => t.status === "in_transit");
  const arrived = new Set(
    inTransit.length
      ? (
          await db
            .selectDistinct({ id: stockLedger.refId })
            .from(stockLedger)
            .innerJoin(stockTransfers, eq(stockTransfers.id, stockLedger.refId))
            .where(
              and(
                eq(stockLedger.businessId, businessId),
                eq(stockLedger.refType, REF),
                inArray(
                  stockLedger.refId,
                  inTransit.map((t) => t.id),
                ),
                sql`(${stockLedger.warehouseId} = ${stockTransfers.toWarehouseId} OR ${stockLedger.reason} = 'manual_adjustment')`,
              ),
            )
        ).map((r) => r.id)
      : [],
  );
  const names = await placeNames(db, businessId);
  return {
    rows: page.map(({ fromWarehouseId, toWarehouseId, ...t }) => ({
      ...t,
      ...names({ ...t, fromWarehouseId, toWarehouseId }),
      ...(totals.get(t.id) ?? { items: 0, qty: 0 }),
      partlyReceived: arrived.has(t.id),
    })),
    more: found.length > input.limit,
  };
}

/** How many transfers are on their way to this branch (Home's alerts, the Transfers tab badge). */
export async function countIncomingTransfers(db: DbClient, businessId: string, branchId: string | null): Promise<number> {
  const conditions = [eq(stockTransfers.businessId, businessId), eq(stockTransfers.status, "in_transit")];
  if (branchId) conditions.push(eq(stockTransfers.toBranchId, branchId));
  const [row] = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(stockTransfers)
    .where(and(...conditions));
  return Number(row?.n ?? 0);
}

/** A transfer still on its way from or to one of these places (they can't be closed until it's done). */
export async function transferOnTheWay(tx: Db, businessId: string, placeIds: string[]): Promise<string | null> {
  if (!placeIds.length) return null;
  const [row] = await tx
    .select({ number: stockTransfers.number })
    .from(stockTransfers)
    .where(
      and(
        eq(stockTransfers.businessId, businessId),
        eq(stockTransfers.status, "in_transit"),
        sql`(${inArray(stockTransfers.fromWarehouseId, placeIds)} OR ${inArray(stockTransfers.toWarehouseId, placeIds)})`,
      ),
    )
    .limit(1);
  return row?.number ?? null;
}
