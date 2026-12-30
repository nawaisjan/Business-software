/**
 * Generates the MariaDB/MySQL schema (src/schema-mysql/) from the SQLite schema (src/schema/),
 * so the two never drift: one definition, two dialects. Run after any schema change:
 *   pnpm --filter @business-suite/db db:generate:mysql
 * A core test fails if the committed files are out of date.
 *
 * Column mapping (plans/research/mariadb.md):
 * - id / foreignId → char(36) ascii; enums → varchar(32); JSON/long text → mediumtext; other text → varchar(255)
 * - integer → bigint (money in paisa and millisecond timestamps need 64 bits); boolean mode → boolean
 * - blob → longblob (item images, shop logo)
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(root, "src/schema");
const TARGET = join(root, "src/schema-mysql");
/** Text columns that hold JSON or long text: too big (and never indexed) for varchar. */
const LONG_TEXT = new Set(["data", "details", "payload", "fbr_qr_data", "fbr_error", "bill_footer", "composition", "formula"]);
/** Hand-written per dialect (column helpers), not generated. */
const HAND_WRITTEN = new Set(["_helpers.ts"]);
/** Desktop-only tables (the outbox, the pull cursor, which device this install is): not on the server. */
const DESKTOP_ONLY = new Set(["sync-queue.ts", "sync-state.ts", "this-device.ts"]);

function convert(file, source) {
  let out = source
    .replace(/^export \* from "\.\/([a-z-]+)";\n/gm, (line, name) => (DESKTOP_ONLY.has(`${name}.ts`) ? "" : line))
    .replace(/\bsqliteTable\(/g, "mysqlTable(")
    .replace(/\btext\("([a-z_]+)", \{ enum: (\w+) \}\)/g, 'varchar("$1", { length: 32, enum: $2 })')
    .replace(/\btext\("([a-z_]+)"\)/g, (_, name) => (LONG_TEXT.has(name) ? `mediumtext("${name}")` : `varchar("${name}", { length: 255 })`))
    .replace(/\binteger\("([a-z_]+)", \{ mode: "boolean" \}\)/g, 'boolean("$1")')
    .replace(/\binteger\("([a-z_]+)"(?:, \{ mode: "number" \})?\)/g, 'bigint("$1", { mode: "number" })')
    .replace(/\bblob\("([a-z_]+)", \{ mode: "buffer" \}\)/g, 'longblob("$1")')
    // A table pointing at itself (categories → parent) needs the column type spelled out.
    .replace(/\bAnySQLiteColumn\b/g, "AnyMySqlColumn");

  // Rebuild the drizzle import from what the file now uses.
  out = out.replace(/import \{([^}]*)\} from "drizzle-orm\/sqlite-core";/, (_, names) => {
    const kept = names.split(",").map((n) => n.trim()).filter((n) => ["uniqueIndex", "index", "primaryKey"].includes(n));
    const used = ["mysqlTable", "varchar", "mediumtext", "bigint", "boolean"].filter((n) => new RegExp(`\\b${n}\\(`).test(out));
    const types = /\bAnyMySqlColumn\b/.test(out) ? ["type AnyMySqlColumn"] : [];
    return `import { ${[...used, ...kept, ...types].join(", ")} } from "drizzle-orm/mysql-core";`;
  });
  if (/\blongblob\(/.test(out)) {
    out = out.replace(/import \{([^}]*)\} from "\.\/_helpers";/, (_, names) => `import {${names.trimEnd()}, longblob } from "./_helpers";`);
    if (!/from "\.\/_helpers"/.test(out)) out = `import { longblob } from "./_helpers";\n${out}`;
  }
  if (/sqlite|\b(integer|text|blob)\(/.test(out.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))) {
    throw new Error(`${file}: a column type the MySQL generator doesn't know yet — extend scripts/generate-mysql-schema.mjs`);
  }
  return `// GENERATED from src/schema/${file} by scripts/generate-mysql-schema.mjs — do not edit by hand.\n${out}`;
}

/** Every generated file: { "sales.ts": "…" }. */
export function generateMysqlSchema() {
  const files = {};
  for (const file of readdirSync(SOURCE).sort()) {
    if (!file.endsWith(".ts") || HAND_WRITTEN.has(file) || DESKTOP_ONLY.has(file)) continue;
    files[file] = convert(file, readFileSync(join(SOURCE, file), "utf8"));
  }
  return files;
}

export const MYSQL_SCHEMA_DIR = TARGET;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(TARGET, { recursive: true });
  for (const [file, content] of Object.entries(generateMysqlSchema())) writeFileSync(join(TARGET, file), content);
  console.log(`Generated ${Object.keys(generateMysqlSchema()).length} files in src/schema-mysql/`);
}
