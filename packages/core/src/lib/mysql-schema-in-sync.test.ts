import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const dbRoot = dirname(require.resolve("@business-suite/db/package.json"));

/**
 * The MariaDB schema is generated from the SQLite one (packages/db/scripts/generate-mysql-schema.mjs).
 * If someone changes a table and forgets to regenerate, the server would run a different schema.
 */
describe("MariaDB schema", () => {
  it("is generated from the current SQLite schema (run: pnpm --filter @business-suite/db db:generate:mysql)", async () => {
    const { generateMysqlSchema, MYSQL_SCHEMA_DIR } = (await import(
      pathToFileURL(join(dbRoot, "scripts/generate-mysql-schema.mjs")).href
    )) as { generateMysqlSchema: () => Record<string, string>; MYSQL_SCHEMA_DIR: string };
    const stale = Object.entries(generateMysqlSchema())
      .filter(([file, content]) => {
        try {
          return readFileSync(join(MYSQL_SCHEMA_DIR, file), "utf8") !== content;
        } catch {
          return true;
        }
      })
      .map(([file]) => file);
    expect(stale).toEqual([]);
  });
});
