import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import {
  keepOneClearing,
  keepOnePaymentEdit,
  keepOneSaleEdit,
  recordAudit,
  settleTransfer,
  undoExtraCharge,
  withTransaction,
  type Db,
} from "@business-suite/core";
import { syncDevices, syncSameWork } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import type { PushEntry, RowData } from "./protocol";
import type { SyncDevice } from "./server";

/**
 * The same work done on two devices while they were offline: a bill or a khata payment edited on
 * both, a cheque cleared on both, a transfer received on both. Each device's copy is whole and
 * right, so only the server, which gets both, can see that the shop now counts it twice.
 * - A push notes such work as its rows arrive (noteSameWork).
 * - It is settled once every device that did it has sent everything (settleSameWork): a push can
 *   end in the middle of a bill, but a till pulls only after its whole outbox is up. One of them
 *   stays and the rest is undone the way a person would undo it, with rows that every till pulls.
 */

type Kind = (typeof syncSameWork.$inferSelect)["kind"];

const SETTLE: Record<Kind, (tx: Db, businessId: string, refId: string) => Promise<string | null>> = {
  sale: keepOneSaleEdit,
  payment: keepOnePaymentEdit,
  cheque: keepOneClearing,
  cheque_charge: undoExtraCharge,
  transfer: settleTransfer,
};

/** The edited fields that say the same document was worked on, by table. */
const DOCUMENTS: Record<string, { kind: Kind; field: string }> = {
  sales: { kind: "sale", field: "voided_at" },
  cheques: { kind: "cheque", field: "status" },
};

/** Devices (null = the web) that changed the same row or document, unseen by the till now pushing. */
type Others = (string | null)[];

async function note(tx: MysqlDbClient, device: SyncDevice, kind: Kind, refId: string, others: Others): Promise<void> {
  if (!others.length) return;
  const tills = others.filter((d): d is string => d != null && d !== device.deviceId);
  // Another till still sending its part (it hasn't pulled since its last push) settles it when it is done.
  const sending = tills.length
    ? await tx
        .select({ deviceId: syncDevices.deviceId })
        .from(syncDevices)
        .where(
          and(inArray(syncDevices.deviceId, tills), sql`${syncDevices.lastPushAt} >= COALESCE(${syncDevices.lastPullAt}, 0)`),
        )
    : [];
  await tx
    .insert(syncSameWork)
    .ignore()
    .values([device, ...sending].map(({ deviceId }) => ({ deviceId, kind, refId })));
}

/** An edit of a row that others also edited (`others` by field, unseen by this till). */
export async function noteSameEdit(
  tx: MysqlDbClient,
  device: SyncDevice,
  entry: PushEntry,
  others: Map<string, Others>,
): Promise<void> {
  const doc = DOCUMENTS[entry.table];
  if (doc) await note(tx, device, doc.kind, entry.rowId, others.get(doc.field) ?? []);
}

/** A ledger row from a push that another device may have written the like of. `isNew`: it wasn't here yet. */
export async function noteSameRow(
  tx: MysqlDbClient,
  device: SyncDevice,
  entry: PushEntry,
  data: RowData,
  start: number,
  isNew: boolean,
): Promise<void> {
  const refId = data.ref_id as string;
  const authors = async (from: SQL) => {
    const [rows] = (await tx.execute(
      sql`SELECT DISTINCT c.device_id AS d FROM ${from}
          AND c.business_id = ${device.businessId} AND c.table_name = ${entry.table} AND c.seq <= ${start}`,
    )) as unknown as [{ d: string | null }[]];
    return rows.map((r) => r.d);
  };
  if (!isNew) {
    // The undo of an entry has the same id everywhere: a payment edited here and there.
    if (entry.table !== "ledger_events" || data.ref_type !== "reversal") return;
    const others = await authors(sql`sync_changes c WHERE c.row_id = ${entry.rowId}`);
    if (!others.includes(device.deviceId)) await note(tx, device, "payment", refId, others);
    return;
  }
  const kind =
    entry.table === "stock_ledger" && data.ref_type === "stock_transfer"
      ? "transfer"
      : entry.table === "ledger_events" && data.ref_type === "cheque_charge"
        ? "cheque_charge"
        : null;
  if (!kind) return;
  const others = await authors(
    sql`${sql.identifier(entry.table)} l JOIN sync_changes c ON c.row_id = l.id
        WHERE l.ref_type = ${data.ref_type} AND l.ref_id = ${refId} AND c.seq > ${entry.seen}
          AND (c.device_id IS NULL OR c.device_id <> ${device.deviceId})`,
  );
  // One bank charge too many: the one arriving. A transfer is settled as a whole.
  await note(tx, device, kind, kind === "transfer" ? refId : entry.rowId, others);
}

/** Settles the work this device shares with others. Runs when it pulls: everything it wrote is here by then. */
export async function settleSameWork(db: MysqlDbClient, device: SyncDevice): Promise<void> {
  const mine = await db.select().from(syncSameWork).where(eq(syncSameWork.deviceId, device.deviceId));
  for (const { kind, refId } of mine) {
    await withTransaction(db as unknown as Db, async (handle) => {
      const tx = handle as unknown as MysqlDbClient;
      const { businessId } = device;
      // No push of this shop runs meanwhile.
      await tx.execute(sql`SELECT seq FROM sync_counters WHERE business_id = ${businessId} FOR UPDATE`);
      const same = and(eq(syncSameWork.kind, kind), eq(syncSameWork.refId, refId));
      await tx.delete(syncSameWork).where(and(eq(syncSameWork.deviceId, device.deviceId), same));
      const [sending] = await tx
        .select({ deviceId: syncSameWork.deviceId })
        .from(syncSameWork)
        .where(and(ne(syncSameWork.deviceId, device.deviceId), same))
        .limit(1);
      if (sending) return;
      const summary = await SETTLE[kind](handle, businessId, refId);
      if (!summary) return;
      await recordAudit(handle, {
        businessId,
        actor: null,
        deviceCode: device.deviceCode,
        action: "sync.conflict",
        entityType: kind,
        entityId: refId,
        summary,
      });
    });
  }
}
