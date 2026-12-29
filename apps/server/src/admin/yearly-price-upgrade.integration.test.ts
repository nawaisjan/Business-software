import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connectTestMariaDb, workerDatabase } from "@business-suite/core/test-utils";
import { migrateMysql, type MysqlDbClient } from "@business-suite/db/mysql";

const require = createRequire(import.meta.url);
const MIGRATIONS = path.join(path.dirname(require.resolve("@business-suite/db/package.json")), "migrations-mysql");
/** The last migration before shops paid per year. */
const BEFORE_YEARLY = "0060_";

const name = workerDatabase("yearly_upgrade");
let db: MysqlDbClient | null = null;
let oldFolder = "";
afterAll(async () => {
  await (db?.$client as unknown as { end(): Promise<void> } | undefined)?.end();
  if (oldFolder) fs.rmSync(oldFolder, { recursive: true, force: true });
  const admin = connectTestMariaDb();
  await admin.execute(sql.raw(`DROP DATABASE IF EXISTS \`${name}\``));
  await (admin.$client as unknown as { end(): Promise<void> }).end();
});

/** The migrations of the version before (up to BEFORE_YEARLY), in a folder of their own. */
function oldMigrations(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bs-old-migrations-"));
  const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS, "meta/_journal.json"), "utf8"));
  const last = journal.entries.findIndex((e: { tag: string }) => e.tag.startsWith(BEFORE_YEARLY));
  journal.entries = journal.entries.slice(0, last + 1);
  fs.mkdirSync(path.join(folder, "meta"));
  fs.writeFileSync(path.join(folder, "meta/_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries) fs.copyFileSync(path.join(MIGRATIONS, `${tag}.sql`), path.join(folder, `${tag}.sql`));
  return folder;
}

it("a price set per month before the update becomes the same price for 12 months", async () => {
  const admin = connectTestMariaDb();
  await admin.execute(sql.raw(`DROP DATABASE IF EXISTS \`${name}\``));
  await admin.execute(sql.raw(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`));
  await (admin.$client as unknown as { end(): Promise<void> }).end();
  db = connectTestMariaDb(name);
  oldFolder = oldMigrations();
  await migrateMysql(db, oldFolder);

  const now = Date.now();
  for (const id of ["shop-own", "shop-usual"])
    await db.execute(
      sql`INSERT INTO businesses (id, name, business_type, created_at, updated_at) VALUES (${id}, ${id}, 'general', ${now}, ${now})`,
    );
  await db.execute(sql`INSERT INTO admin_settings (id, monthly_price) VALUES (1, 250000)`);
  await db.execute(sql`INSERT INTO shop_accounts (business_id, monthly_price, created_at) VALUES ('shop-own', 200000, ${now})`);
  await db.execute(sql`INSERT INTO shop_accounts (business_id, created_at) VALUES ('shop-usual', ${now})`);

  await migrateMysql(db);

  const [settings] = (await db.execute(sql`SELECT yearly_price AS price FROM admin_settings`)) as unknown as [
    { price: number }[],
  ];
  expect(settings.map((r) => Number(r.price))).toEqual([3_000_000]);
  const [shops] = (await db.execute(
    sql`SELECT business_id AS id, yearly_price AS price FROM shop_accounts ORDER BY business_id`,
  )) as unknown as [{ id: string; price: number | null }[]];
  expect(shops.map((r) => [r.id, r.price == null ? null : Number(r.price)])).toEqual([
    ["shop-own", 2_400_000],
    ["shop-usual", null],
  ]);
  const [left] = (await db.execute(
    sql`SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = ${name} AND column_name = 'monthly_price'`,
  )) as unknown as [{ n: number }[]];
  expect(Number(left[0]!.n)).toBe(0);
}, 180_000); // every migration from an empty database
