import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { migrateSqlite } from "@business-suite/db";
import * as schema from "@business-suite/db/schema";
import { getCostPosition } from "./stock-cost";
import { getItemLedger } from "../reports/get-item-ledger";
import { TEST_DB } from "../test-utils/create-test-db";

const require = createRequire(import.meta.url);
const migrationsFolder = path.join(path.dirname(require.resolve("@business-suite/db/package.json")), "migrations");
const COSTING_MIGRATION = "0009_left_machine_man";

/** A copy of the migrations folder that stops just before the costing migration. */
function migrationsBeforeCosting(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bs-migrations-"));
  fs.cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  const cut = journal.entries.findIndex((e: { tag: string }) => e.tag === COSTING_MIGRATION);
  journal.entries = journal.entries.slice(0, cut);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

// SQLite-only by nature (the desktop's database file and its own migration history).
describe.skipIf(TEST_DB === "mariadb")("costing baseline migration (existing shop upgrading)", () => {
  it("values each item's existing stock at its purchase price, once, and leaves unpriced items unvalued", async () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    const db = drizzle(sqlite, { schema });
    const oldFolder = migrationsBeforeCosting();
    migrate(db, { migrationsFolder: oldFolder });
    fs.rmSync(oldFolder, { recursive: true, force: true });

    // A shop as it looked before costing (raw SQL: the old stock_ledger has no value_delta).
    const t = Date.now();
    sqlite.exec(`
      INSERT INTO businesses (id, name, business_type, created_at) VALUES ('b1', 'Shop', 'retail', ${t});
      INSERT INTO warehouses (id, business_id, name, created_at) VALUES ('w1', 'b1', 'Main', ${t}), ('w2', 'b1', 'Godown', ${t});
      INSERT INTO items (id, business_id, name, sale_price, purchase_price, opening_stock, created_at) VALUES
        ('priced', 'b1', 'Cup', 20000, 15000, 0, ${t}),
        ('unpriced', 'b1', 'Bowl', 20000, NULL, 0, ${t}),
        ('sold-out', 'b1', 'Plate', 20000, 9000, 0, ${t});
      INSERT INTO stock_ledger (id, business_id, warehouse_id, item_id, change_qty, reason, created_at) VALUES
        ('s1', 'b1', 'w1', 'priced', 10, 'purchase', ${t}),
        ('s2', 'b1', 'w2', 'priced', 4, 'purchase', ${t}),
        ('s3', 'b1', 'w1', 'priced', -3, 'sale', ${t}),
        ('s4', 'b1', 'w1', 'unpriced', 5, 'opening_stock', ${t}),
        ('s5', 'b1', 'w1', 'sold-out', 2, 'purchase', ${t}),
        ('s6', 'b1', 'w1', 'sold-out', -2, 'sale', ${t});
      INSERT INTO sales (id, business_id, invoice_number, date, subtotal, total, created_at) VALUES ('sale1', 'b1', 'A-000001', ${t}, 60000, 60000, ${t});
      INSERT INTO sale_items (id, sale_id, item_id, qty, unit_price, line_total) VALUES ('l1', 'sale1', 'priced', 3, 20000, 60000);
    `);

    migrateSqlite(sqlite, migrationsFolder);

    expect(await getCostPosition(db, "b1", "priced")).toEqual({ qty: 11, value: 165000 });
    expect(await getCostPosition(db, "b1", "unpriced")).toEqual({ qty: 5, value: 0 });
    expect(await getCostPosition(db, "b1", "sold-out")).toEqual({ qty: 0, value: 0 });

    const baseline = sqlite.prepare("SELECT id, change_qty, reason FROM stock_ledger WHERE reason = 'cost_revaluation'").all() as {
      id: string;
      change_qty: number;
    }[];
    expect(baseline).toHaveLength(1);
    expect(baseline[0]!.change_qty).toBe(0);
    expect(baseline[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    // Old sale lines keep no cost (reported as estimates), and history isn't touched.
    expect(sqlite.prepare("SELECT unit_cost, cost_total FROM sale_items WHERE id = 'l1'").get()).toEqual({ unit_cost: null, cost_total: null });
    expect((await getItemLedger(db, { businessId: "b1", itemId: "priced" })).map((r) => r.changeQty).sort((a, b) => a - b)).toEqual([-3, 4, 10]);

    // Running migrations again (next app start) adds nothing.
    migrateSqlite(sqlite, migrationsFolder);
    expect(await getCostPosition(db, "b1", "priced")).toEqual({ qty: 11, value: 165000 });
  });
});
