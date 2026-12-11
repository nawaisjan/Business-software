import { and, desc, eq, lt, or } from "drizzle-orm";
import { auditLog, type DbClient } from "@business-suite/db";

export interface AuditLogRow {
  id: string;
  createdAt: number;
  userName: string | null;
  deviceCode: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  details: Record<string, unknown> | null;
}

export interface ListAuditLogInput {
  businessId: string;
  /** Page size, newest first (default 100, max 500). */
  limit?: number;
  /** Cursor: only entries after this one in newest-first order (pass the last row shown). */
  before?: AuditLogCursor;
}

/** (createdAt, id) — time alone would skip rows that share a millisecond at a page edge. */
export interface AuditLogCursor {
  createdAt: number;
  id: string;
}

export async function listAuditLog(db: DbClient, input: ListAuditLogInput): Promise<AuditLogRow[]> {
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
  const conditions = [eq(auditLog.businessId, input.businessId)];
  const before = input.before;
  if (before) {
    conditions.push(
      or(lt(auditLog.createdAt, before.createdAt), and(eq(auditLog.createdAt, before.createdAt), lt(auditLog.id, before.id)))!,
    );
  }
  return (await db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit)
    )
    .map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      userName: r.userName,
      deviceCode: r.deviceCode,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      summary: r.summary,
      details: r.details ? (JSON.parse(r.details) as Record<string, unknown>) : null,
    }));
}
