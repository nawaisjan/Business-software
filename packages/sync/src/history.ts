import { and, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm";
import { syncChanges, syncCleanups, syncCounters, syncDevices } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";

/**
 * How much of the server's change log nobody needs any more (plans/research/data-growth.md, A).
 * It only counts: nothing here deletes a change.
 */

const DAY = 24 * 60 * 60_000;
/** Every change stays at least this long, also in a shop with no tills. */
const KEEP_MS = 7 * DAY;
/** A till away longer than this no longer holds the log back. */
const TILL_AWAY_MS = 60 * DAY;

/** Counts each shop's old changes, at most once a day per shop. A shop that fails doesn't stop the others. */
export async function countOldHistory(db: MysqlDbClient): Promise<void> {
  const shops = await db
    .select({ businessId: syncCounters.businessId, seq: syncCounters.seq, last: syncCleanups })
    .from(syncCounters)
    .leftJoin(syncCleanups, eq(syncCleanups.businessId, syncCounters.businessId))
    .where(or(isNull(syncCleanups.checkedAt), lte(syncCleanups.checkedAt, Date.now() - DAY)));
  const errors: unknown[] = [];
  for (const { businessId, seq, last } of shops) await countShop(db, businessId, seq, last).catch((e) => errors.push(e));
  if (errors.length) throw new AggregateError(errors, `Old history not counted for ${errors.length} shop(s)`);
}

async function countShop(
  db: MysqlDbClient,
  businessId: string,
  seq: number,
  last: typeof syncCleanups.$inferSelect | null,
): Promise<void> {
  const now = Date.now();
  // Age comes from where the counter stood, not from a change's `at`: that is when the edit was
  // made, so a till back from a month offline sends new changes with old times.
  let { oldSeq, markSeq, markAt } = last ?? { oldSeq: 0, markSeq: seq, markAt: now };
  if (now - markAt >= KEEP_MS) [oldSeq, markSeq, markAt] = [markSeq, seq, now];

  const [tills] = await db
    .select({ behind: sql<number | null>`MIN(${syncDevices.pulledSeq})` })
    .from(syncDevices)
    .where(and(eq(syncDevices.businessId, businessId), gt(syncDevices.lastPullAt, now - TILL_AWAY_MS)));
  // Below, not up to: the newest change and the one each till last pulled show whether the server
  // was put back from a backup (server.ts, wasRestored).
  const neededFrom = Math.min(oldSeq, tills?.behind ?? oldSeq);
  const [old] = await db
    .select({
      rowCount: sql`COUNT(*)`.mapWith(Number),
      byteCount: sql`COALESCE(SUM(LENGTH(${syncChanges.data}) + COALESCE(LENGTH(${syncChanges.changed}), 0)), 0)`.mapWith(Number),
    })
    .from(syncChanges)
    .where(and(eq(syncChanges.businessId, businessId), lt(syncChanges.seq, neededFrom)));

  const found = { oldSeq, markSeq, markAt, ...old!, checkedAt: now };
  await db
    .insert(syncCleanups)
    .values({ businessId, ...found })
    .onDuplicateKeyUpdate({ set: found });
}
