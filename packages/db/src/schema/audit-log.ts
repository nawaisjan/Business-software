import { sqliteTable, text, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

/**
 * APPEND-ONLY activity log: who did what, when, on which device, with the values involved.
 * Never UPDATE or DELETE a row (there is deliberately no function that does). User name is
 * a snapshot so the log still reads correctly if the staff member is later renamed.
 * See plans/research/audit-and-backups.md.
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    businessId: foreignId("business_id").references(() => businesses.id),
    userId: text("user_id"),
    userName: text("user_name"),
    deviceCode: text("device_code"),
    /** Dotted action name, e.g. "sale.void", "auth.loginFailed", "access.denied". */
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    /** One plain-language line for the activity list. */
    summary: text("summary").notNull(),
    /** JSON with the values involved (before/after, amounts, document numbers). */
    details: text("details"),
    createdAt: createdAt(),
  },
  (t) => ({
    byBusinessTime: index("audit_log_business_created_idx").on(t.businessId, t.createdAt),
  }),
);

export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;
