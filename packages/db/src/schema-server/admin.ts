import { bigint, boolean, char, index, int, mysqlTable, primaryKey, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, foreignId, id } from "../schema-mysql/_helpers";
import { businesses } from "../schema-mysql";

/**
 * The Admin panel (plans/Admin panel plan.md): our own team's logins, what each shop pays, and
 * what the team did. Server-only and never synced; a shop's own tables don't know about them.
 * Days are "YYYY-MM-DD" in Pakistan, money is paisa.
 */

export const ADMIN_ROLES = ["admin", "support"] as const;
export const SHOP_PAYMENT_METHODS = ["cash", "bank", "jazzcash", "easypaisa", "other"] as const;

const day = (name: string) => char(name, { length: 10 });

/** Someone in our team. They sign in with a password and a code from their phone. */
export const admins = mysqlTable(
  "admins",
  {
    id: id(),
    name: varchar("name", { length: 100 }).notNull(),
    /** Lower case. */
    email: varchar("email", { length: 254 }).notNull(),
    role: varchar("role", { length: 16, enum: ADMIN_ROLES }).notNull(),
    /** Null until they open their link and choose one. */
    passwordHash: varchar("password_hash", { length: 255 }),
    /** The phone app's secret, encrypted with ADMIN_SECRET_KEY. */
    totpSecret: varchar("totp_secret", { length: 255 }),
    /** The last 30-second step a code was accepted for: each code works once. */
    totpLastStep: int("totp_last_step").notNull().default(0),
    failedAttempts: int("failed_attempts").notNull().default(0),
    lockedUntil: bigint("locked_until", { mode: "number" }),
    createdAt: createdAt(),
    archivedAt: bigint("archived_at", { mode: "number" }),
  },
  (t) => ({ email: uniqueIndex("admins_email_idx").on(t.email) }),
);

export const adminSessions = mysqlTable(
  "admin_sessions",
  {
    tokenHash: char("token_hash", { length: 64 }).primaryKey(),
    adminId: foreignId("admin_id")
      .notNull()
      .references(() => admins.id),
    createdAt: createdAt(),
    lastSeenAt: bigint("last_seen_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
  },
  (t) => ({ admin: index("admin_sessions_admin_idx").on(t.adminId) }),
);

/** For a lost phone: each opens the panel once instead of the phone's code. */
export const adminBackupCodes = mysqlTable(
  "admin_backup_codes",
  {
    adminId: foreignId("admin_id")
      .notNull()
      .references(() => admins.id),
    codeHash: char("code_hash", { length: 64 }).notNull(),
    usedAt: bigint("used_at", { mode: "number" }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.adminId, t.codeHash] }) }),
);

/** What the team did. Append-only. `businessId` when it was about a shop. */
export const adminActivity = mysqlTable(
  "admin_activity",
  {
    id: id(),
    at: bigint("at", { mode: "number" }).notNull(),
    adminId: foreignId("admin_id").references(() => admins.id),
    adminName: varchar("admin_name", { length: 100 }).notNull(),
    action: varchar("action", { length: 40 }).notNull(),
    businessId: foreignId("business_id").references(() => businesses.id),
    summary: varchar("summary", { length: 500 }).notNull(),
  },
  (t) => ({
    at: index("admin_activity_at_idx").on(t.at),
    business: index("admin_activity_business_idx").on(t.businessId, t.at),
  }),
);

/** One row (id 1): what applies to every shop. */
export const adminSettings = mysqlTable("admin_settings", {
  id: int("id").primaryKey(),
  trialDays: int("trial_days").notNull().default(14),
  /** Days a shop keeps working online after its trial or paid time ends. */
  warningDays: int("warning_days").notNull().default(7),
  /** Off: a late shop stays "late" until someone stops it by hand. */
  autoStop: boolean("auto_stop").notNull().default(false),
  /** Per month, paisa. 0: not set yet. */
  monthlyPrice: bigint("monthly_price", { mode: "number" }).notNull().default(0),
  /** Shown to shops: account numbers and names. */
  howToPay: varchar("how_to_pay", { length: 1000 }).notNull().default(""),
  /** 923001234567, or empty. */
  whatsApp: varchar("whatsapp", { length: 20 }).notNull().default(""),
});

/**
 * Where a shop stands with us. Its status is worked out from these (apps/server/src/shop-status.ts),
 * never stored. No end day at all: active for good (shops from before the panel).
 */
export const shopAccounts = mysqlTable("shop_accounts", {
  businessId: foreignId("business_id")
    .primaryKey()
    .references(() => businesses.id),
  /** The last day of the trial; ignored once the shop has paid. */
  trialEndsOn: day("trial_ends_on"),
  /** The last day paid for. */
  paidUntil: day("paid_until"),
  /** Its own price per month (paisa); null: the usual one. */
  monthlyPrice: bigint("monthly_price", { mode: "number" }),
  /** Stopped by hand. */
  stoppedAt: bigint("stopped_at", { mode: "number" }),
  stopReason: varchar("stop_reason", { length: 200 }),
  createdAt: createdAt(),
});

/** Money a shop paid us. Append-only: a wrong one is cancelled by a row that points at it. */
export const shopPayments = mysqlTable(
  "shop_payments",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** Paisa; negative on a cancelling row. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    method: varchar("method", { length: 16, enum: SHOP_PAYMENT_METHODS }).notNull(),
    months: int("months").notNull(),
    coversFrom: day("covers_from").notNull(),
    coversTo: day("covers_to").notNull(),
    /** The shop's paid-until day before this payment, to go back to if it is cancelled. */
    previousPaidUntil: day("previous_paid_until"),
    note: varchar("note", { length: 300 }),
    cancels: foreignId("cancels"),
    adminId: foreignId("admin_id")
      .notNull()
      .references(() => admins.id),
    adminName: varchar("admin_name", { length: 100 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => ({
    business: index("shop_payments_business_idx").on(t.businessId, t.createdAt),
    created: index("shop_payments_created_idx").on(t.createdAt),
    cancels: uniqueIndex("shop_payments_cancels_idx").on(t.cancels),
  }),
);

/** What our team wants to remember about a shop. The shop never sees it. */
export const shopNotes = mysqlTable(
  "shop_notes",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    text: varchar("text", { length: 1000 }).notNull(),
    adminName: varchar("admin_name", { length: 100 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => ({ business: index("shop_notes_business_idx").on(t.businessId, t.createdAt) }),
);

/**
 * A link that works once and for a short time:
 * - ownerPassword: a shop's owner chooses a new password (`businessId`)
 * - shopInvite: a new owner sets up their shop (`shopName`, `ownerName`, `login`)
 * - teamInvite: someone in our team sets their password and phone app (`adminId`)
 */
export const oneTimeLinks = mysqlTable(
  "one_time_links",
  {
    id: id(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    kind: varchar("kind", { length: 16, enum: ["ownerPassword", "shopInvite", "teamInvite"] }).notNull(),
    businessId: foreignId("business_id").references(() => businesses.id),
    adminId: foreignId("admin_id").references(() => admins.id),
    shopName: varchar("shop_name", { length: 255 }),
    ownerName: varchar("owner_name", { length: 255 }),
    login: varchar("login", { length: 254 }),
    createdAt: createdAt(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    usedAt: bigint("used_at", { mode: "number" }),
  },
  (t) => ({ token: uniqueIndex("one_time_links_token_idx").on(t.tokenHash) }),
);

export type Admin = typeof admins.$inferSelect;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export type ShopAccount = typeof shopAccounts.$inferSelect;
export type ShopPaymentMethod = (typeof SHOP_PAYMENT_METHODS)[number];
