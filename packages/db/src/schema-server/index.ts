import {
  mysqlTable,
  varchar,
  bigint,
  boolean,
  char,
  int,
  mediumtext,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/mysql-core";
import { FBR_ENVS } from "@business-suite/types";
import { id, foreignId, createdAt } from "../schema-mysql/_helpers";
import { branches, businesses, users, devices } from "../schema-mysql";

export * from "./admin";

/**
 * Server-only tables (MariaDB): sign-in, device tokens, sessions, pairing codes
 * (plans/research/server-auth.md). Hand-written — they have no desktop counterpart — and never
 * synced. Secrets are stored only as SHA-256 (tokens, codes) or scrypt (passwords) hashes.
 */

/** Hex SHA-256 of a random token or code. */
const tokenHash = (name: string) => char(name, { length: 64 });

/** An owner's sign-in: phone (normalised, 923001234567) and/or email (lower case), and a password. */
export const ownerLogins = mysqlTable(
  "owner_logins",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    userId: foreignId("user_id")
      .notNull()
      .references(() => users.id),
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 20 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    /** Consecutive wrong passwords; the lockout grows like the PIN's. */
    failedAttempts: int("failed_attempts").notNull().default(0),
    lockedUntil: bigint("locked_until", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => ({
    email: uniqueIndex("owner_logins_email_idx").on(t.email),
    phone: uniqueIndex("owner_logins_phone_idx").on(t.phone),
    user: uniqueIndex("owner_logins_user_idx").on(t.userId),
  }),
);

/** A device's long-lived credential: every request authenticates with it (it fixes the tenant). */
export const deviceTokens = mysqlTable(
  "device_tokens",
  {
    tokenHash: tokenHash("token_hash").primaryKey(),
    deviceId: foreignId("device_id")
      .notNull()
      .references(() => devices.id),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    createdAt: createdAt(),
    lastUsedAt: bigint("last_used_at", { mode: "number" }),
    revokedAt: bigint("revoked_at", { mode: "number" }),
    /** Signed in from a browser (not a paired till): any staff member logs in there, at their own branch. */
    browser: boolean("browser").notNull().default(false),
    /** The desktop app's version on this till, as it last said (tills before 0.8 don't say). */
    appVersion: varchar("app_version", { length: 20 }),
  },
  (t) => ({ device: index("device_tokens_device_idx").on(t.deviceId) }),
);

/** A signed-in user on one device (PIN or password). Idle and absolute expiry; revoked on sign-out. */
export const authSessions = mysqlTable(
  "auth_sessions",
  {
    tokenHash: tokenHash("token_hash").primaryKey(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    deviceId: foreignId("device_id")
      .notNull()
      .references(() => devices.id),
    userId: foreignId("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    lastSeenAt: bigint("last_seen_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
  },
  (t) => ({ device: index("auth_sessions_device_idx").on(t.deviceId) }),
);

/** One-time codes an owner creates to add a till; short-lived, single use. */
export const pairingCodes = mysqlTable(
  "pairing_codes",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    codeHash: tokenHash("code_hash").notNull(),
    createdBy: foreignId("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    usedAt: bigint("used_at", { mode: "number" }),
    /** The device that redeemed it. */
    deviceId: foreignId("device_id").references(() => devices.id),
    /** The branch the new till works at (plans/research/branches.md, B5). */
    branchId: foreignId("branch_id").references(() => branches.id),
  },
  (t) => ({ code: uniqueIndex("pairing_codes_code_idx").on(t.codeHash) }),
);

/**
 * "Scan with your phone" (onboarding): a new computer asks to join and shows this request as a QR
 * code; the owner's phone, signed in to the shop, approves it for a branch. Only the computer
 * holding the secret collects the result: a pairing code minted then and redeemed at once.
 */
export const linkRequests = mysqlTable("link_requests", {
  id: id(),
  secretHash: tokenHash("secret_hash").notNull(),
  createdAt: createdAt(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  /** Set by the approval: the shop, the branch the computer works at, its name and who approved. */
  businessId: foreignId("business_id").references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  deviceName: varchar("device_name", { length: 60 }),
  approvedBy: foreignId("approved_by").references(() => users.id),
  approvedAt: bigint("approved_at", { mode: "number" }),
  /** When the computer collected its code; the request is spent. */
  usedAt: bigint("used_at", { mode: "number" }),
});

/**
 * The server's change log (plans/research/sync-engine.md): every write to a synced table, from a
 * device's push, the web or sign-up, recorded by triggers (sync-triggers-mysql.ts). `seq` counts
 * per business and is taken under a lock on the business's counter, so it is commit order: a
 * device that pulled up to N has every change up to N.
 */
export const syncChanges = mysqlTable(
  "sync_changes",
  {
    businessId: foreignId("business_id").notNull(),
    seq: bigint("seq", { mode: "number" }).notNull(),
    tableName: varchar("table_name", { length: 64 }).notNull(),
    rowId: foreignId("row_id").notNull(),
    op: varchar("op", { length: 8, enum: ["insert", "update"] }).notNull(),
    /** Updates: JSON array of the changed columns. */
    changed: mediumtext("changed"),
    /** JSON: the whole row for an insert; the changed columns plus edit stamps for an update. Blobs as hex. */
    data: mediumtext("data").notNull(),
    /** When the edit was made (ms; the device's time, corrected to the server's clock, for pushes). */
    at: bigint("at", { mode: "number" }).notNull(),
    /** The device whose push made this change; null for writes made on the server (web, sign-up). */
    deviceId: foreignId("device_id"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.businessId, t.seq] }),
    row: index("sync_changes_row_idx").on(t.businessId, t.tableName, t.rowId, t.seq),
  }),
);

/** Per business: the last change's `seq`. Its row lock orders the business's writes. */
export const syncCounters = mysqlTable("sync_counters", {
  businessId: foreignId("business_id").primaryKey(),
  seq: bigint("seq", { mode: "number" }).notNull().default(0),
});

/**
 * Per business: how much of `sync_changes` every till already has, so it could go
 * (packages/sync/src/history.ts). Apart from `sync_counters`, whose row every write locks.
 */
export const syncCleanups = mysqlTable("sync_cleanups", {
  businessId: foreignId("business_id").primaryKey(),
  /** Changes up to here are at least 7 days old. */
  oldSeq: bigint("old_seq", { mode: "number" }).notNull(),
  /** The last change at `markAt`: becomes `oldSeq` 7 days later. */
  markSeq: bigint("mark_seq", { mode: "number" }).notNull(),
  markAt: bigint("mark_at", { mode: "number" }).notNull(),
  /** What the last count found: changes nobody needs any more, and their text's size. */
  rowCount: bigint("row_count", { mode: "number" }).notNull(),
  byteCount: bigint("byte_count", { mode: "number" }).notNull(),
  checkedAt: bigint("checked_at", { mode: "number" }).notNull(),
});

/** Per device: the last outbox entry applied (so a retried push is applied once) and when it last synced. */
export const syncDevices = mysqlTable("sync_devices", {
  deviceId: foreignId("device_id")
    .primaryKey()
    .references(() => devices.id),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  lastPushedSeq: bigint("last_pushed_seq", { mode: "number" }).notNull().default(0),
  lastPushAt: bigint("last_push_at", { mode: "number" }),
  lastPullAt: bigint("last_pull_at", { mode: "number" }),
  /** The last change it has applied, as its last pull said; 0 until it has said so. */
  pulledSeq: bigint("pulled_seq", { mode: "number" }).notNull().default(0),
  /** The last change it was ever sent. A till that has more got it from a database this one is an older backup of. */
  sentSeq: bigint("sent_seq", { mode: "number" }),
  /** Why its last push failed, and since when; null once one goes through (shown in the Admin panel). */
  problem: varchar("problem", { length: 500 }),
  problemAt: bigint("problem_at", { mode: "number" }),
});

/**
 * Work a device's push shares with another device: both did it while they couldn't see each other's
 * (packages/sync/src/same-work.ts). Settled, and gone from here, once the device has sent everything.
 */
export const syncSameWork = mysqlTable(
  "sync_same_work",
  {
    deviceId: foreignId("device_id").notNull(),
    kind: varchar("kind", { length: 16, enum: ["sale", "payment", "cheque", "cheque_charge", "transfer"] }).notNull(),
    refId: foreignId("ref_id").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.deviceId, t.kind, t.refId] }) }),
);

/**
 * A business's FBR Digital Invoicing keys (plans/research/fbr-integration.md): one per environment,
 * encrypted with the server's key (AES-256-GCM); only the last four characters are ever shown.
 * Replaced, never kept in the clear, never synced.
 */
export const fbrKeys = mysqlTable(
  "fbr_keys",
  {
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    env: varchar("env", { length: 16, enum: FBR_ENVS }).notNull(),
    /** iv.tag.ciphertext, base64 parts. */
    secret: varchar("secret", { length: 1024 }).notNull(),
    last4: char("last4", { length: 4 }).notNull(),
    createdAt: createdAt(),
    createdBy: foreignId("created_by").references(() => users.id),
  },
  (t) => ({ pk: primaryKey({ columns: [t.businessId, t.env] }) }),
);

/** Every call made to FBR for a bill: what was sent, what came back (kept for checking; never the key). */
export const fbrAttempts = mysqlTable(
  "fbr_attempts",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** The bill (null for a sandbox test scenario). */
    saleId: foreignId("sale_id"),
    env: varchar("env", { length: 16, enum: FBR_ENVS }).notNull(),
    /** "validate" or "post". */
    step: varchar("step", { length: 16 }).notNull(),
    request: mediumtext("request").notNull(),
    httpStatus: int("http_status"),
    response: mediumtext("response"),
    /** What it meant: accepted, refused, retry, unknown, key (a key or IP problem). */
    outcome: varchar("outcome", { length: 16 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => ({ sale: index("fbr_attempts_sale_idx").on(t.businessId, t.saleId) }),
);

export type FbrKey = typeof fbrKeys.$inferSelect;
export type FbrAttempt = typeof fbrAttempts.$inferSelect;
export type OwnerLogin = typeof ownerLogins.$inferSelect;
export type AuthSession = typeof authSessions.$inferSelect;
