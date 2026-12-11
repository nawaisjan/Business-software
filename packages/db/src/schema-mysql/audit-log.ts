// GENERATED from src/schema/audit-log.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, mediumtext, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

/**
 * APPEND-ONLY activity log: who did what, when, on which device, with the values involved.
 * Never UPDATE or DELETE a row (there is deliberately no function that does). User name is
 * a snapshot so the log still reads correctly if the staff member is later renamed.
 * See plans/research/audit-and-backups.md.
 */
export const auditLog = mysqlTable(
  "audit_log",
  {
    id: id(),
    businessId: foreignId("business_id").references(() => businesses.id),
    userId: varchar("user_id", { length: 255 }),
    userName: varchar("user_name", { length: 255 }),
    deviceCode: varchar("device_code", { length: 255 }),
    /** Dotted action name, e.g. "sale.void", "auth.loginFailed", "access.denied". */
    action: varchar("action", { length: 255 }).notNull(),
    entityType: varchar("entity_type", { length: 255 }),
    entityId: varchar("entity_id", { length: 255 }),
    /** One plain-language line for the activity list. */
    summary: varchar("summary", { length: 255 }).notNull(),
    /** JSON with the values involved (before/after, amounts, document numbers). */
    details: mediumtext("details"),
    createdAt: createdAt(),
  },
  (t) => ({
    byBusinessTime: index("audit_log_business_created_idx").on(t.businessId, t.createdAt),
  }),
);

export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;
