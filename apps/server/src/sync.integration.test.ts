import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "@business-suite/core/test-utils";
import { auditLog, items, parties } from "@business-suite/db/schema-mysql";
import { syncDevices } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import type { PullResponse, PushEntry, PushResponse, RowData } from "@business-suite/sync";
import { buildServer } from "./app";
import { testClient } from "./test-client";

/** The sync endpoints (plans/research/sync-engine.md): the server's side, driven with JSON like a till would. */
describe("sync (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;
  const { post, result, signUp, pairTill } = testClient(() => app);

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
  });
  afterEach(() => app.close());

  const call = (path: string, body: unknown, deviceToken: string) => post(path, body, { authorization: `Bearer ${deviceToken}` });
  const pull = async (token: string, after = 0, limit = 1000): Promise<PullResponse> => {
    const res = await call("/sync/pull", { after, limit }, token);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const push = (token: string, entries: PushEntry[], deviceTime = Date.now()) =>
    call("/sync/push", { deviceTime, entries }, token);
  const pushed = async (token: string, entries: PushEntry[], deviceTime?: number): Promise<PushResponse> => {
    const res = await push(token, entries, deviceTime);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const lastSeq = async (token: string) => (await pull(token)).changes.at(-1)!.seq;

  /** A shop (owner on the web, device A) with a paired till B, and a customer both can see. */
  async function shopWithTill() {
    const owner = await signUp();
    const o = { device: owner.deviceToken, session: owner.sessionToken };
    const till = await pairTill(o);
    const party = await result(
      "partiesCreate",
      [{ name: "Ali", type: "customer", phone: "0300 1111111", openingBalance: 500 }],
      o,
    );
    const partyRow = (await pull(till.deviceToken)).changes.find((c) => c.table === "parties" && c.rowId === party.id)!.data;
    return { owner, o, till, party, partyRow, businessId: owner.context.business.id };
  }

  /** A till's outbox entry for a new customer, shaped like the SQLite trigger writes it. */
  const newParty = (base: RowData, seq: number, name: string): PushEntry => {
    const rowId = crypto.randomUUID();
    return {
      seq,
      table: "parties",
      rowId,
      op: "insert",
      changed: null,
      data: { ...base, id: rowId, name, version: 1 },
      at: Date.now(),
      seen: 0,
    };
  };
  const edit = (rowId: string, seq: number, fields: RowData, at: number, seen: number): PushEntry => ({
    seq,
    table: "parties",
    rowId,
    op: "update",
    changed: Object.keys(fields),
    data: { ...fields, version: 2, updated_at: at, updated_by: null },
    at,
    seen,
  });

  describe("change log", () => {
    it("records every write of a shop in commit order, numbered from 1, and only that shop's", async () => {
      const owner = await signUp();
      await signUp("0300-7654321", "Other Shop");
      const { changes, more } = await pull(owner.deviceToken);
      expect(more).toBe(false);
      expect(changes.map((c) => c.seq)).toEqual(changes.map((_, i) => i + 1));
      expect(changes[0]).toMatchObject({ table: "businesses", rowId: owner.context.business.id, op: "insert" });
      expect(changes.some((c) => c.data.name === "Other Shop")).toBe(false);
    });

    it("records an edit as the changed fields plus who and when; an edit that changes nothing isn't recorded", async () => {
      const { o, till, party } = await shopWithTill();
      const after = await lastSeq(till.deviceToken);
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali Raza", phone: "0300 1111111" }], o);
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali Raza", phone: "0300 1111111" }], o);
      const { changes } = await pull(till.deviceToken, after);
      const edits = changes.filter((c) => c.table === "parties");
      expect(edits).toEqual([
        {
          seq: after + 1,
          table: "parties",
          rowId: party.id,
          op: "update",
          data: { name: "Ali Raza", version: 2, updated_at: expect.any(Number), updated_by: expect.any(String) },
        },
      ]);
    });

    it("pages through changes", async () => {
      const owner = await signUp();
      const first = await pull(owner.deviceToken, 0, 2);
      expect(first.changes).toHaveLength(2);
      expect(first.more).toBe(true);
      const rest = await pull(owner.deviceToken, first.changes[1]!.seq);
      expect(rest.changes[0]!.seq).toBe(3);
    });

    it("refuses deleting synced rows and changing append-only rows, even in SQL", async () => {
      const { party } = await shopWithTill();
      await expect(db.execute(sql`DELETE FROM parties WHERE id = ${party.id}`)).rejects.toThrow(/never deleted/);
      await expect(db.execute(sql`UPDATE ledger_events SET created_at = 0`)).rejects.toThrow(/append-only/);
    });
  });

  describe("push", () => {
    it("applies a till's new rows and edits, files them under the till, and applies a retried push once", async () => {
      const { till, partyRow, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      const entries = [newParty(partyRow, 1, "Bilal"), edit(party.id, 2, { phone: "0300 2222222" }, Date.now(), seen)];
      expect(await pushed(till.deviceToken, entries)).toEqual({ acked: 2, rejected: [] });
      expect(await pushed(till.deviceToken, entries)).toEqual({ acked: 2, rejected: [] });

      const rows = await db.select().from(parties).where(eq(parties.name, "Bilal"));
      expect(rows).toHaveLength(1);
      const [edited] = await db.select().from(parties).where(eq(parties.id, party.id));
      expect(edited!.phone).toBe("0300 2222222");
      const changes = await db.execute(sql`SELECT device_id FROM sync_changes WHERE seq > ${seen}`);
      expect((changes[0] as unknown as { device_id: string }[]).map((c) => c.device_id)).toEqual([
        till.device.id,
        till.device.id,
      ]);
      const [state] = await db.select().from(syncDevices).where(eq(syncDevices.deviceId, till.device.id));
      expect(state!.lastPushedSeq).toBe(2);
    });

    it("refuses the whole batch when one row belongs to another shop; nothing is applied", async () => {
      const { till, partyRow } = await shopWithTill();
      const other = await signUp("0300-7654321", "Other Shop");
      const bad = newParty({ ...partyRow, business_id: other.context.business.id }, 2, "Intruder");
      const res = await push(till.deviceToken, [newParty(partyRow, 1, "Bilal"), bad]);
      expect(res.statusCode).toBe(400);
      expect(await db.select().from(parties).where(eq(parties.name, "Bilal"))).toHaveLength(0);
      expect(await db.select().from(parties).where(eq(parties.name, "Intruder"))).toHaveLength(0);
    });

    it("refuses edits to another shop's rows, moving a row to another shop, and bill lines under another shop's bill", async () => {
      const { till, party } = await shopWithTill();
      const other = await signUp("0300-7654321", "Other Shop");
      const theirParty = await result("partiesCreate", [{ name: "Theirs", type: "customer" }], {
        device: other.deviceToken,
        session: other.sessionToken,
      });
      const seen = await lastSeq(till.deviceToken);
      for (const entries of [
        [edit(theirParty.id, 1, { name: "Hacked" }, Date.now(), seen)],
        [edit(party.id, 1, { business_id: other.context.business.id }, Date.now(), seen)],
        [
          {
            seq: 1,
            table: "sale_items",
            rowId: crypto.randomUUID(),
            op: "insert",
            changed: null,
            data: { sale_id: crypto.randomUUID() },
            at: Date.now(),
            seen,
          } as PushEntry,
        ],
      ]) {
        entries[0]!.data.id ??= entries[0]!.rowId;
        expect((await push(till.deviceToken, entries)).statusCode).toBe(400);
      }
      expect((await db.select().from(parties).where(eq(parties.id, theirParty.id)))[0]!.name).toBe("Theirs");
    });

    it("refuses changes to append-only rows, unsynced tables and columns the server doesn't know", async () => {
      const { till, partyRow } = await shopWithTill();
      const ledger = (await pull(till.deviceToken)).changes.find((c) => c.table === "ledger_events")!;
      const cases: [PushEntry, RegExp][] = [
        [newParty({ ...partyRow, loyalty_tier: "gold" }, 1, "New"), /newer version than the server \(parties\.loyalty_tier\)/],
        [{ ...newParty(partyRow, 1, "X"), table: "pin_lockouts" }, /isn't a synced table/],
        [
          {
            seq: 1,
            table: "ledger_events",
            rowId: ledger.rowId,
            op: "update",
            changed: ["created_at"],
            data: { created_at: 0 },
            at: Date.now(),
            seen: 0,
          },
          /can't be changed/,
        ],
      ];
      for (const [entry, message] of cases) {
        const res = await push(till.deviceToken, [entry]);
        expect(res.statusCode).toBe(400);
        expect(res.json().error).toMatch(message);
      }
    });

    it("takes pushes from two tills and a web edit at the same moment; changes stay numbered without gaps", async () => {
      const { o, till, partyRow } = await shopWithTill();
      const third = await pairTill(o, "Counter 3");
      const replies = await Promise.all([
        push(till.deviceToken, [newParty(partyRow, 1, "From B"), newParty(partyRow, 2, "From B too")]),
        push(third.deviceToken, [newParty(partyRow, 1, "From C")]),
        result("partiesCreate", [{ name: "From the web", type: "customer" }], o),
      ]);
      expect(replies.slice(0, 2).map((r) => r.statusCode)).toEqual([200, 200]);
      const { changes } = await pull(till.deviceToken);
      expect(changes.map((c) => c.seq)).toEqual(changes.map((_, i) => i + 1));
      expect(changes.filter((c) => c.table === "parties").map((c) => c.data.name)).toEqual(
        expect.arrayContaining(["From B", "From B too", "From C", "From the web"]),
      );
    });

    it("never fails when two tills push at the same moment, round after round", async () => {
      const { o, till, partyRow } = await shopWithTill();
      const third = await pairTill(o, "Counter 3");
      for (let round = 1; round <= 20; round++) {
        const replies = await Promise.all([
          push(till.deviceToken, [newParty(partyRow, round, `B${round}`)]),
          push(third.deviceToken, [newParty(partyRow, round, `C${round}`)]),
        ]);
        expect(replies.map((r) => [r.statusCode, r.statusCode === 200 ? "" : r.body])).toEqual([
          [200, ""],
          [200, ""],
        ]);
      }
      const { changes } = await pull(till.deviceToken);
      expect(changes.map((c) => c.seq)).toEqual(changes.map((_, i) => i + 1));
    });

    it("keeps why a till's push fails until one goes through, without the shop's data", async () => {
      const { till, partyRow, party } = await shopWithTill();
      const problem = async () =>
        (await db.select().from(syncDevices).where(eq(syncDevices.deviceId, till.device.id)))[0]?.problem ?? null;
      const missing = edit(crypto.randomUUID(), 1, { name: "Gone" }, Date.now(), 0);
      expect((await push(till.deviceToken, [missing])).statusCode).toBe(400);
      expect(await problem()).toBe("The server doesn't have the parties row this till changed.");
      const [stuck] = await db.select().from(syncDevices).where(eq(syncDevices.deviceId, till.device.id));
      expect(stuck!.problemAt).toBeGreaterThan(Date.now() - 60_000);
      // A database error names the values it refused: only its code is kept.
      const tooLong = newParty(partyRow, 1, "Secret name ".repeat(100));
      expect((await push(till.deviceToken, [tooLong])).statusCode).toBe(500);
      expect(await problem()).toBe("Server error (ER_DATA_TOO_LONG)");
      await pushed(till.deviceToken, [edit(party.id, 1, { name: "Fine" }, Date.now(), await lastSeq(till.deviceToken))]);
      expect(await problem()).toBeNull();
    });

    it("says it was put back from a backup when a till's last change isn't here any more", async () => {
      const { till, partyRow } = await shopWithTill();
      const last = (await pull(till.deviceToken)).changes.at(-1)!;
      const ask = async (body: object) => (await call("/sync/pull", { limit: 10, ...body }, till.deviceToken)).json();
      expect(await ask({ after: last.seq, lastRow: last.rowId })).toEqual({ changes: [], more: false });
      expect(await ask({ after: last.seq })).toEqual({ changes: [], more: false }); // an app from before
      const gone = { changes: [], more: false, restored: true };
      expect(await ask({ after: last.seq + 5, lastRow: last.rowId })).toEqual(gone);
      expect(await ask({ after: last.seq, lastRow: crypto.randomUUID() })).toEqual(gone);
      const entry = newParty(partyRow, 1, "Not yet");
      const res = await call(
        "/sync/push",
        { deviceTime: Date.now(), entries: [entry], after: last.seq + 5, lastRow: last.rowId },
        till.deviceToken,
      );
      expect(res.json()).toEqual({ acked: 0, rejected: [], restored: true });
      expect(await db.select().from(parties).where(eq(parties.name, "Not yet"))).toHaveLength(0);
    });

    it("refuses a till that isn't paired", async () => {
      expect((await call("/sync/pull", { after: 0 }, "made-up-token")).statusCode).toBe(401);
    });
  });

  describe("conflicts: the later edit wins, field by field, and is logged", () => {
    const conflicts = () => db.select().from(auditLog).where(eq(auditLog.action, "sync.conflict"));

    it("keeps a web edit over an older offline edit of the same field, and tells the till the winning value", async () => {
      const { o, till, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      const offlineEditAt = Date.now() - 60_000;
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali (web)", phone: "0300 1111111" }], o);

      const reply = await pushed(till.deviceToken, [edit(party.id, 1, { name: "Ali (till)" }, offlineEditAt, seen)]);
      expect(reply.rejected).toEqual([{ table: "parties", rowId: party.id, values: { name: "Ali (web)" } }]);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]!.name).toBe("Ali (web)");
      const [log] = await conflicts();
      expect(JSON.parse(log!.details!).fields).toEqual([
        { field: "name", kept: "Ali (web)", discarded: "Ali (till)", keptFrom: "an edit made elsewhere" },
      ]);
      expect(log).toMatchObject({ entityType: "parties", entityId: party.id, deviceCode: "B" });
    });

    it("keeps a newer offline edit over an older web edit", async () => {
      const { o, till, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali (web)", phone: "0300 1111111" }], o);
      const reply = await pushed(till.deviceToken, [edit(party.id, 1, { name: "Ali (till)" }, Date.now() + 5, seen)]);
      expect(reply.rejected).toEqual([]);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]!.name).toBe("Ali (till)");
      expect(JSON.parse((await conflicts())[0]!.details!).fields[0]).toMatchObject({ kept: "Ali (till)", keptFrom: "till B" });
    });

    it("keeps both edits when they changed different fields, with no conflict", async () => {
      const { o, till, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali", phone: "0300 9999999" }], o);
      expect(
        (await pushed(till.deviceToken, [edit(party.id, 1, { name: "Ali Raza" }, Date.now() - 60_000, seen)])).rejected,
      ).toEqual([]);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]).toMatchObject({
        name: "Ali Raza",
        phone: "0300 9999999",
      });
      expect(await conflicts()).toHaveLength(0);
    });

    it("an older till's edit of a medicine keeps the formula it doesn't know about", async () => {
      const { o, till } = await shopWithTill();
      const composition = [{ salt: "Paracetamol", strength: "500mg" }];
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 0, composition }], o);
      const seen = await lastSeq(till.deviceToken);
      // A till from before formulas sends only the columns it has, and only the ones it changed.
      const oldEdit = { ...edit(item.id, 1, { name: "Panadol Tab", sale_price: 4000 }, Date.now(), seen), table: "items" };
      expect((await pushed(till.deviceToken, [oldEdit])).rejected).toEqual([]);
      expect((await db.select().from(items).where(eq(items.id, item.id)))[0]).toMatchObject({
        name: "Panadol Tab",
        salePrice: 4000,
        formula: "Paracetamol 500mg",
      });
    });

    it("lets an edit win, whatever the clocks say, when the till had already seen the other edit", async () => {
      const { o, till, party } = await shopWithTill();
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali (web)", phone: "0300 1111111" }], o);
      const seen = await lastSeq(till.deviceToken);
      await pushed(till.deviceToken, [edit(party.id, 1, { name: "Ali (till)" }, Date.now() - 3_600_000, seen)]);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]!.name).toBe("Ali (till)");
      expect(await conflicts()).toHaveLength(0);
    });

    it("corrects for a till clock that is wrong", async () => {
      const { o, till, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      await result("partiesUpdate", [{ partyId: party.id, name: "Ali (web)", phone: "0300 1111111" }], o);
      // The till's clock is an hour slow; its edit was made a moment ago, clearly after the web edit
      // (a real gap, so the two never land in the same millisecond).
      await new Promise((r) => setTimeout(r, 20));
      const tillNow = Date.now() - 3_600_000;
      await pushed(till.deviceToken, [edit(party.id, 1, { name: "Ali (till)" }, tillNow - 1, seen)], tillNow);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]!.name).toBe("Ali (till)");
    });

    it("doesn't count a till's own earlier push as a conflict", async () => {
      const { till, party } = await shopWithTill();
      const seen = await lastSeq(till.deviceToken);
      await pushed(till.deviceToken, [edit(party.id, 1, { name: "One" }, Date.now() - 2, seen)]);
      await pushed(till.deviceToken, [edit(party.id, 2, { name: "Two" }, Date.now() - 1, seen)]);
      expect((await db.select().from(parties).where(eq(parties.id, party.id)))[0]!.name).toBe("Two");
      expect(await conflicts()).toHaveLength(0);
    });
  });

  describe("snapshot", () => {
    it("pages through a table's current rows for the shop only; bill lines through their bill", async () => {
      const { owner, o, till, businessId } = await shopWithTill();
      await signUp("0300-7654321", "Other Shop");
      await result("partiesCreate", [{ name: "Bilal", type: "supplier" }], o);
      const item = await result("itemsCreate", [{ name: "Panadol", salePrice: 35, openingStock: 10 }], o);
      await result(
        "salesCreate",
        [
          {
            partyId: null,
            date: Date.now(),
            items: [{ itemId: item.id, qty: 1, unitPrice: 35 }],
            payments: [{ accountId: owner.context.cashAccountId, amount: 35 }],
            channel: "pos",
          },
        ],
        o,
      );

      const snap = async (table: string, afterId?: string, limit = 1000) =>
        (await call("/sync/snapshot", { table, afterId, limit }, till.deviceToken)).json();
      expect((await snap("businesses")).rows.map((r: RowData) => r.id)).toEqual([businessId]);
      const page1 = await snap("parties", undefined, 1);
      expect(page1.more).toBe(true);
      const page2 = await snap("parties", page1.rows[0].id, 1);
      expect(page2.more).toBe(false);
      expect([page1.rows[0].name, page2.rows[0].name].sort()).toEqual(["Ali", "Bilal"]);
      expect((await snap("sale_items")).rows).toHaveLength(1);
      expect((await call("/sync/snapshot", { table: "sync_queue" }, till.deviceToken)).statusCode).toBe(400);

      const status = (await call("/sync/status", {}, till.deviceToken)).json();
      expect(status.seq).toBe(await lastSeq(till.deviceToken));
    });
  });
});
