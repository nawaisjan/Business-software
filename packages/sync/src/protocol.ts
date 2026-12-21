import { z } from "zod";

/**
 * The sync protocol between a till and the server (plans/research/sync-engine.md). Every call is
 * authenticated by the device token; the business always comes from the token.
 * - POST /sync/push      outbox entries, in write order → what was applied
 * - POST /sync/pull      the business's changes after a cursor, in commit order
 * - POST /sync/status    the business's current change number (where a snapshot starts)
 * - POST /sync/snapshot  one table's current rows, a page at a time (a new till's first sync)
 * - POST /sync/check     the business's row counts and ledger totals (after a shop's first upload)
 * Row data is JSON with the database's column names; blobs are hex.
 */

export const SYNC_PATHS = {
  push: "/sync/push",
  pull: "/sync/pull",
  status: "/sync/status",
  snapshot: "/sync/snapshot",
  check: "/sync/check",
} as const;

/**
 * What must agree after a shop's first upload (B5): every synced table's row count, plus the
 * totals of the ledgers (stock, khata, cash, books). Written once, read on both databases.
 * The activity log is left out: the server adds its own entries (sign-in, going online).
 */
export const CHECKED_TOTALS: Record<string, string> = {
  stock_ledger: "SUM(change_qty) + SUM(value_delta)",
  ledger_events: "SUM(amount_delta)",
  account_ledger: "SUM(amount_delta)",
  journal_lines: "SUM(ABS(amount))",
};
export const UNCHECKED_TABLES = new Set(["audit_log"]);

/** table → "rows" or a ledger total → its value. */
export type Fingerprint = Record<string, number>;

export interface CheckResponse {
  fingerprint: Fingerprint;
}

/** Tables or totals where two fingerprints differ ("stock_ledger total: 12 here, 10 online"). */
export function fingerprintDifferences(here: Fingerprint, online: Fingerprint): string[] {
  const keys = [...new Set([...Object.keys(here), ...Object.keys(online)])].sort();
  return keys
    .filter((k) => (here[k] ?? 0) !== (online[k] ?? 0))
    .map((k) => `${k}: ${here[k] ?? 0} here, ${online[k] ?? 0} online`);
}

/** One row's data, by column name. */
export type RowData = Record<string, unknown>;

const rowData = z.record(z.unknown());
const uuid = z.string().uuid();

export const pushEntrySchema = z.object({
  /** The entry's place in the till's outbox (write order). */
  seq: z.number().int().positive(),
  table: z.string().min(1).max(64),
  rowId: uuid,
  op: z.enum(["insert", "update"]),
  /** Updates: the changed columns. */
  changed: z.array(z.string()).nullable(),
  data: rowData,
  /** When the write happened, on the till's clock (ms). */
  at: z.number().int(),
  /** The last server change the till had pulled when it wrote this. */
  seen: z.number().int().nonnegative(),
});
export type PushEntry = z.infer<typeof pushEntrySchema>;

/**
 * How far a till has pulled: the change's number and its row. When the server no longer has that
 * change it was put back from an older backup: it answers `restored` and does nothing else, and
 * the till sends the whole shop again. Tills from before this send no `lastRow`.
 */
const cursor = { after: z.number().int().nonnegative(), lastRow: uuid.nullish() };
export type Cursor = { after: number; lastRow?: string | null };

export const pushRequestSchema = z.object({
  /** The till's clock when sending: the server corrects edit times by the difference. */
  deviceTime: z.number().int(),
  entries: z.array(pushEntrySchema).max(1000),
  ...cursor,
  after: cursor.after.optional(),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export interface RejectedFields {
  table: string;
  rowId: string;
  /** The server's values for fields where a later edit made elsewhere won, or a number that was already used. */
  values: RowData;
}

export interface PushResponse {
  /** Every outbox entry up to this one is applied (or was already). */
  acked: number;
  rejected: RejectedFields[];
  restored?: true;
}

export const pullRequestSchema = z.object({
  ...cursor,
  limit: z.number().int().min(1).max(1000).default(500),
});
export type PullRequest = z.input<typeof pullRequestSchema>;

export interface Change {
  seq: number;
  table: string;
  rowId: string;
  op: "insert" | "update";
  data: RowData;
}

export interface PullResponse {
  changes: Change[];
  /** More changes are waiting after the last one. */
  more: boolean;
  restored?: true;
}

export interface StatusResponse {
  /** The business's latest change number. */
  seq: number;
  /** The row that change was about; null before any change. */
  lastRow: string | null;
}

export const snapshotRequestSchema = z.object({
  table: z.string().min(1).max(64),
  /** Rows after this id (ids ascending); omit for the first page. */
  afterId: uuid.optional(),
  limit: z.number().int().min(1).max(1000).default(500),
});
export type SnapshotRequest = z.input<typeof snapshotRequestSchema>;

export interface SnapshotResponse {
  rows: RowData[];
  more: boolean;
}

/** How a till reaches the server: POST `path` with a JSON body, resolving with the JSON reply. */
export type SyncTransport = <T>(path: (typeof SYNC_PATHS)[keyof typeof SYNC_PATHS], body: unknown) => Promise<T>;

/**
 * A shop that worked offline goes online (POST /auth/go-online, no token yet): the owner's new
 * login, and the rows the server needs before anything else (the business, its branches, this
 * till, the owner). Everything else follows by push.
 */
export const goOnlineRequestSchema = z.object({
  login: z.string(),
  password: z.string(),
  rows: z
    .array(z.object({ table: z.enum(["businesses", "branches", "devices", "users"]), data: rowData }))
    .min(4)
    .max(200),
});
export type GoOnlineRequest = z.infer<typeof goOnlineRequestSchema>;
export interface GoOnlineResponse {
  deviceToken: string;
}
