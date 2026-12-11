import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { businesses } from "@business-suite/db/schema";
import { createBackup, listBackups, pruneBackups, isDailyBackupDue, backupFileName } from "@business-suite/db/backup";
import { createTestDb } from "../test-utils/create-test-db";
import { TEST_DB } from "../test-utils/create-test-db";

// SQLite-only by nature (the desktop's database file and its own migration history).
describe.skipIf(TEST_DB === "mariadb")("automatic backups (integration)", () => {
  let dir: string;
  let db: Awaited<ReturnType<typeof createTestDb>>;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bs-backup-test-"));
    db = await createTestDb();
    await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" });
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("writes a consistent, checked copy that contains the data", async () => {
    const backup = await createBackup(db.$client, dir, "daily", new Date(2026, 11, 1, 9, 30, 0));
    expect(backup.name).toBe("daily-20261201-093000.db");
    const copy = new Database(backup.path, { readonly: true });
    expect((copy.prepare("select name from businesses").get() as { name: string }).name).toBe("Test Shop");
    copy.close();
  });

  it("a backup is one self-contained file (no -wal/-shm side files), even from a WAL database", async () => {
    const livePath = path.join(dir, "live.db");
    const live = new Database(livePath);
    live.pragma("journal_mode = WAL");
    live.exec("create table t (x integer); insert into t values (42);");
    const backupDir = path.join(dir, "backups");
    const backup = await createBackup(live, backupDir, "daily", new Date(2026, 0, 1));
    live.close();
    expect(fs.readdirSync(backupDir)).toEqual([backup.name]);
    const copy = new Database(backup.path, { readonly: true });
    expect(copy.pragma("journal_mode", { simple: true })).toBe("delete");
    expect((copy.prepare("select x from t").get() as { x: number }).x).toBe(42);
    copy.close();
  });

  it("never overwrites a backup made in the same second", async () => {
    const at = new Date(2026, 11, 1, 9, 30, 0);
    const a = await createBackup(db.$client, dir, "manual", at);
    const b = await createBackup(db.$client, dir, "manual", at);
    expect(a.path).not.toBe(b.path);
    expect(listBackups(dir)).toHaveLength(2);
  });

  it("lists only its own backup files, newest first", async () => {
    fs.writeFileSync(path.join(dir, "notes.txt"), "x");
    await createBackup(db.$client, dir, "daily", new Date(2026, 0, 1));
    await createBackup(db.$client, dir, "pre-update", new Date(2026, 0, 3));
    await createBackup(db.$client, dir, "daily", new Date(2026, 0, 2));
    expect(listBackups(dir).map((b) => `${b.kind}:${new Date(b.createdAt).getDate()}`)).toEqual([
      "pre-update:3",
      "daily:2",
      "daily:1",
    ]);
  });

  it("keeps only the newest N backups of a kind and leaves other kinds alone", async () => {
    for (let d = 1; d <= 5; d++) await createBackup(db.$client, dir, "daily", new Date(2026, 0, d));
    await createBackup(db.$client, dir, "pre-update", new Date(2026, 0, 1));
    const deleted = pruneBackups(dir, "daily", 3);
    expect(deleted).toHaveLength(2);
    const left = listBackups(dir);
    expect(left.filter((b) => b.kind === "daily").map((b) => new Date(b.createdAt).getDate())).toEqual([5, 4, 3]);
    expect(left.filter((b) => b.kind === "pre-update")).toHaveLength(1);
  });

  it("a daily backup is due when there is none or the newest is a day old", async () => {
    const day = 24 * 60 * 60 * 1000;
    const t0 = new Date(2026, 0, 1, 10, 0, 0).getTime();
    expect(isDailyBackupDue(dir, t0)).toBe(true);
    await createBackup(db.$client, dir, "daily", new Date(t0));
    expect(isDailyBackupDue(dir, t0 + day - 1)).toBe(false);
    expect(isDailyBackupDue(dir, t0 + day)).toBe(true);
    // A pre-update backup does not count as the daily one.
    await createBackup(db.$client, dir, "pre-update", new Date(t0 + day));
    expect(isDailyBackupDue(dir, t0 + day)).toBe(true);
  });

  it("names files predictably", async () => {
    expect(backupFileName("pre-update", new Date(2026, 4, 9, 7, 5, 3))).toBe("pre-update-20260509-070503.db");
  });
});
