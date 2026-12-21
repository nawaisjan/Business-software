import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "@business-suite/core/test-utils";
import { businesses } from "@business-suite/db/schema-mysql";
import { syncChanges, syncCleanups, syncCounters, syncDevices } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { countOldHistory } from "@business-suite/sync/history";
import { buildServer } from "./app";
import { testClient } from "./test-client";

const DAY = 24 * 60 * 60_000;

/** Counting the change log every till already has (plans/research/data-growth.md, A). Nothing is deleted yet. */
describe("old sync history (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;
  const { post, signUp, pairTill } = testClient(() => app);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T05:00:00Z") });
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });
  const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

  async function shop(login?: string, name?: string) {
    const owner = await signUp(login, name);
    const businessId = owner.context.business.id;
    const o = { device: owner.deviceToken, session: owner.sessionToken };
    return {
      o,
      businessId,
      /** One more change in the shop. */
      change: () => db.update(businesses).set({ name: crypto.randomUUID() }).where(eq(businesses.id, businessId)),
      seq: async () => (await db.select().from(syncCounters).where(eq(syncCounters.businessId, businessId)))[0]!.seq,
      counted: async () => (await db.select().from(syncCleanups).where(eq(syncCleanups.businessId, businessId)))[0],
    };
  }
  const pull = async (token: string, after: number) =>
    expect((await post("/sync/pull", { after, limit: 1 }, { authorization: `Bearer ${token}` })).statusCode).toBe(200);
  /** Puts a till where a real one would be: it last pulled `after`, this long ago. */
  const tillAt = (deviceId: string, pulledSeq: number, ago: number) =>
    db
      .update(syncDevices)
      .set({ pulledSeq, lastPullAt: Date.now() - ago })
      .where(eq(syncDevices.deviceId, deviceId));

  it("keeps what each till has applied, as its pull says it", async () => {
    const s = await shop();
    const till = await pairTill(s.o);
    await pull(till.deviceToken, 3);
    const saved = async () => (await db.select().from(syncDevices).where(eq(syncDevices.deviceId, till.device.id)))[0]!.pulledSeq;
    expect(await saved()).toBe(3);
    await pull(till.deviceToken, 4);
    expect(await saved()).toBe(4);
    // Back again after its own backup was restored.
    await pull(till.deviceToken, 2);
    expect(await saved()).toBe(2);
  });

  it("counts nothing for 7 days, then all but the newest change of a shop without tills, and deletes nothing", async () => {
    const s = await shop();
    const old = await s.seq();
    await countOldHistory(db);
    expect(await s.counted()).toMatchObject({ rowCount: 0, byteCount: 0 });
    pass(6 * DAY);
    await countOldHistory(db);
    expect(await s.counted()).toMatchObject({ rowCount: 0 });
    pass(DAY);
    await countOldHistory(db);
    const [size] = await db
      .select({ bytes: sql<string>`SUM(LENGTH(data) + COALESCE(LENGTH(changed), 0))` })
      .from(syncChanges)
      .where(sql`seq < ${old}`);
    expect(await s.counted()).toMatchObject({ rowCount: old - 1, byteCount: Number(size!.bytes) });
    expect(await db.select().from(syncChanges)).toHaveLength(old);
  });

  it("never counts a change younger than 7 days, however often it runs", async () => {
    const s = await shop();
    const first = await s.seq();
    await countOldHistory(db);
    for (let day = 1; day <= 6; day++) {
      pass(DAY);
      await s.change();
      await countOldHistory(db);
    }
    pass(DAY);
    await countOldHistory(db);
    expect((await s.counted())!.rowCount).toBe(first - 1);
    const second = await s.seq();
    for (let day = 1; day <= 6; day++) {
      pass(DAY);
      await s.change();
      await countOldHistory(db);
      expect((await s.counted())!.rowCount).toBe(first - 1);
    }
    pass(DAY);
    await countOldHistory(db);
    expect((await s.counted())!.rowCount).toBe(second - 1);
  });

  it("waits for the till that is furthest behind, but not for one away over 60 days", async () => {
    const s = await shop();
    const [near, far] = [await pairTill(s.o, "Counter 2"), await pairTill(s.o, "Counter 3")];
    for (const till of [near, far]) await pull(till.deviceToken, 0);
    const old = await s.seq();
    await countOldHistory(db);
    const countWith = async (nearAt: number, farAt: number, farAgo: number) => {
      pass(7 * DAY);
      await tillAt(near.device.id, nearAt, 0);
      await tillAt(far.device.id, farAt, farAgo);
      await countOldHistory(db);
      return (await s.counted())!.rowCount;
    };
    // The change each till last pulled stays: the server checks it to know it wasn't put back from a backup.
    expect(await countWith(old, 4, 0)).toBe(3);
    expect(await countWith(old, 4, 59 * DAY)).toBe(3);
    expect(await countWith(old, 4, 61 * DAY)).toBe(old - 1);
    expect(await countWith(6, 4, 61 * DAY)).toBe(5);
    // A till that hasn't said where it is yet holds everything back.
    expect(await countWith(old, 0, 0)).toBe(0);
  });

  it("counts a shop once a day, and each shop on its own", async () => {
    const [a, b] = [await shop(), await shop("0300-7654321", "Other Shop")];
    const till = await pairTill(b.o);
    await pull(till.deviceToken, 0);
    await countOldHistory(db);
    pass(7 * DAY);
    await tillAt(till.device.id, 2, 0);
    await countOldHistory(db);
    expect((await a.counted())!.rowCount).toBe((await a.seq()) - 1);
    expect((await b.counted())!.rowCount).toBe(1);
    const at = (await b.counted())!.checkedAt;
    await tillAt(till.device.id, 5, 0);
    pass(DAY / 2);
    await countOldHistory(db);
    expect(await b.counted()).toMatchObject({ rowCount: 1, checkedAt: at });
    pass(DAY / 2);
    await countOldHistory(db);
    expect((await b.counted())!.rowCount).toBe(4);
  });
});
