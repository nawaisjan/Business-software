// GENERATED from src/schema/deletions.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, uniqueIndex } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { users } from "./users";
import { DELETED_KINDS, DELETE_REASONS } from "@business-suite/types";

/**
 * Who deleted an entry, when (created_at) and why (plans/research/bills.md "Deleted bills"). The
 * entry itself stays: its own row is marked voided, or (a khata payment) its ledger rows are
 * reversed. Sales keep this on the bill. One row per deleted entry; "Bring back" sets remade_as_id.
 */
export const deletions = mysqlTable(
  "deletions",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    kind: varchar("kind", { length: 32, enum: DELETED_KINDS }).notNull(),
    /** The deleted entry: an expense, a money entry, or a khata payment's ledger_events row. */
    refId: varchar("ref_id", { length: 255 }).notNull(),
    reason: varchar("reason", { length: 32, enum: DELETE_REASONS }).notNull(),
    note: varchar("note", { length: 255 }),
    deletedBy: foreignId("deleted_by").references(() => users.id),
    /** "Bring back": the new entry made from this one. */
    remadeAsId: varchar("remade_as_id", { length: 255 }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    refIdx: uniqueIndex("deletions_ref_idx").on(t.kind, t.refId),
  }),
);

export type Deletion = typeof deletions.$inferSelect;
