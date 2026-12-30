import { sql } from "drizzle-orm";
import { bigint, customType } from "drizzle-orm/mysql-core";
import { currentWriter } from "../writer";

/**
 * MariaDB/MySQL versions of the column helpers in ../schema/_helpers.ts (hand-written; the
 * table files beside this one are generated). IDs stay client-generated UUIDs.
 */
/**
 * UUIDs: ASCII with a binary collation — exact byte comparison (the default text collation is
 * language-aware and case-insensitive, wrong for keys) and a quarter of the size of utf8mb4.
 */
const uuid = customType<{ data: string; driverData: string }>({
  dataType: () => "char(36) CHARACTER SET ascii COLLATE ascii_bin",
});

export const id = () => uuid("id").primaryKey().$defaultFn(() => crypto.randomUUID());

export const foreignId = (name: string) => uuid(name);

/** Unix epoch milliseconds (needs 64 bits). */
export const createdAt = () =>
  bigint("created_at", { mode: "number" }).notNull().$defaultFn(() => Date.now());

/** Images and logos (Buffer), like SQLite's blob in buffer mode. */
export const longblob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "longblob",
});

/** Edit stamps (see ../schema/_helpers.ts). */
export const editStamps = () => ({
  version: bigint("version", { mode: "number" }).notNull().default(1).$onUpdateFn(() => sql`version + 1`),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull().$onUpdateFn(() => Date.now()),
  updatedBy: uuid("updated_by").$onUpdateFn(() => currentWriter()?.userId ?? sql`NULL`),
});

/** Quantities (see ../schema/_helpers.ts): exact DECIMAL(18,3), so 1.5 kg is never rounded to 2. */
export const quantity = customType<{ data: number; driverData: number | string }>({
  dataType: () => "decimal(18,3)",
  fromDriver: (value) => Number(value),
});
