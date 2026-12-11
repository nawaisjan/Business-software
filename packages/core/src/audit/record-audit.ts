import { auditLog, type DbClient } from "@business-suite/db";
import { insertRow } from "../lib/db";

export interface AuditActor {
  id: string;
  name: string;
}

export interface RecordAuditInput {
  businessId: string | null;
  actor: AuditActor | null;
  deviceCode?: string;
  /** Dotted action name, e.g. "sale.void". */
  action: string;
  entityType?: string;
  entityId?: string;
  /** One plain-language line shown in the activity log. */
  summary: string;
  /** Values involved (before/after, amounts, document numbers); stored as JSON. */
  details?: Record<string, unknown>;
  at?: number;
}

/**
 * Appends one activity-log row. There is intentionally no update or delete counterpart:
 * the log is append-only (plans/research/audit-and-backups.md).
 */
export async function recordAudit(db: DbClient, input: RecordAuditInput) {
  return await insertRow(db, auditLog, {
      businessId: input.businessId,
      userId: input.actor?.id ?? null,
      userName: input.actor?.name ?? null,
      deviceCode: input.deviceCode ?? null,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      summary: input.summary,
      details: input.details ? JSON.stringify(input.details) : null,
      ...(input.at != null ? { createdAt: input.at } : {}),
    });
}
