import { sql } from "drizzle-orm";
import { text, integer } from "drizzle-orm/sqlite-core";
import { currentWriter } from "../writer";

/**
 * IDs are client-generated UUIDs, never auto-increment integers.
 * Auto-increment PKs would collide the moment two offline devices each
 * create a row before syncing — see §7 (offline-first sync) in the brief.
 */
export const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export const foreignId = (name: string) => text(name);

/** Unix epoch milliseconds — sortable, timezone-free, safe for merging event logs from multiple devices. */
export const createdAt = () =>
  integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now());

/**
 * Edit stamps for synced rows that can change (plans/research/sync-ready-data.md): drizzle sets
 * them on every insert and update, so no write can forget them. `version` counts edits (1 on
 * insert), `updated_at` is when, `updated_by` the signed-in user (from the writer context). No
 * foreign key on `updated_by`: it's a stamp, and synced rows may arrive before their user.
 * A value given explicitly (a row pulled from the server) is kept as is.
 */
export const editStamps = () => ({
  version: integer("version")
    .notNull()
    .default(1)
    .$onUpdateFn(() => sql`version + 1`),
  updatedAt: integer("updated_at", { mode: "number" })
    .notNull()
    .$onUpdateFn(() => Date.now()),
  updatedBy: text("updated_by").$onUpdateFn(() => currentWriter()?.userId ?? sql`NULL`),
});

/**
 * A quantity: whole or a part (1.5 kg, at most 3 decimals; plans/research/selling-in-parts.md).
 * SQLite keeps 1.5 as is in an integer column (type affinity), so the column type stays integer;
 * MariaDB's version is an exact DECIMAL(18,3).
 */
export const quantity = (name: string) => integer(name, { mode: "number" });
