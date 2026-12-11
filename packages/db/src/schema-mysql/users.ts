// GENERATED from src/schema/users.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { USER_ROLES } from "@business-suite/types";

/**
 * Staff accounts. `branchId` set = they work at that branch only (their PIN is refused at other
 * branches' tills; an admin with a branch is its Branch Manager); empty = all branches.
 * Switched off (left the job) = archived_at: can't log in, kept for history.
 * Wrong-PIN lockouts are kept per device in `pin_lockouts`, not here: this row is synced.
 * `recoveryCodeHash`: the owner's one-time code for a forgotten PIN (plans/research/web-app.md),
 * only its slow hash; replaced each time it is used.
 */
export const users = mysqlTable("users", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: varchar("name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 255 }),
  role: varchar("role", { length: 32, enum: USER_ROLES }).notNull().default("cashier"),
  pinHash: varchar("pin_hash", { length: 255 }).notNull(),
  recoveryCodeHash: varchar("recovery_code_hash", { length: 255 }),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
