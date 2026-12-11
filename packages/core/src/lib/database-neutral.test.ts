import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Core runs on SQLite (desktop) and MariaDB (server), so it must only await queries.
 * SQLite-only calls are allowed in exactly two places: the transaction/insert helpers and
 * the full-text search module (FTS5; MariaDB gets FULLTEXT behind the same functions).
 */
const ALLOWED = new Set(["lib/db.ts", "search/full-text.ts"]);
const SQLITE_ONLY = [/\.get\(\)/, /\.all\(\)/, /\.run\(\)/, /\.returning\(/, /\b(db|tx)\.transaction\(/, /\bDbTransaction\b/];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "test-utils" ? [] : sourceFiles(path);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("core is database-neutral", () => {
  it("uses no SQLite-only query calls outside the helpers and search", () => {
    const root = join(__dirname, "..");
    const offenders = sourceFiles(root).flatMap((file) => {
      const rel = relative(root, file);
      if (ALLOWED.has(rel)) return [];
      // Comments may mention the old calls; only code counts.
      const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      return SQLITE_ONLY.filter((pattern) => pattern.test(code)).map((pattern) => `${rel}: ${pattern}`);
    });
    expect(offenders).toEqual([]);
  });
});
