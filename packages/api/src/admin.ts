import type { ShopStanding } from "./http";

/**
 * The Admin panel's contract (plans/Admin panel plan.md): our own team's panel and the server's
 * /admin-api/<call>, each a POST of `input` answered with `{ result }`. Nothing here carries a
 * shop's sales, stock, khata, customers or suppliers, by design.
 */
export const ADMIN_API_PREFIX = "/admin-api/";
/** Sent with every call: a form or link on another site can't add it, so it can't act as a signed-in admin. */
export const ADMIN_HEADER = "x-business-suite-admin";
/** The admin isn't signed in (or was signed out): back to the sign-in page. */
export const ADMIN_SIGNED_OUT = "admin_signed_out";

export type AdminRole = "admin" | "support";
export type PaymentMethod = "cash" | "bank" | "jazzcash" | "easypaisa" | "other";
export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "bank", "jazzcash", "easypaisa", "other"];

export type ShopStatus = ShopStanding["status"];
export const SHOP_STATUSES: readonly ShopStatus[] = ["active", "trial", "late", "stopped"];

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
}

/** What the panel opens with: nobody in our team yet, signed out, or who it is. */
export type AdminSession = { state: "setup" } | { state: "signedOut" } | { state: "signedIn"; user: AdminUser };

/** Proves who is choosing a password: the setup code (the first admin) or a team link. */
export type EnrolProof = { setupCode: string } | { link: string };
export interface EnrolStart {
  /** Known from the link. */
  name: string | null;
  email: string | null;
  /** For the phone app: as a QR code, and to type by hand. */
  authenticatorUrl: string;
  secret: string;
  /** Sent back unchanged to finish. */
  ticket: string;
}
export type EnrolFinishInput = EnrolProof & { name: string; email: string; password: string; code: string; ticket: string };

export interface Page<T> {
  rows: T[];
  total: number;
}
export const ADMIN_PAGE_SIZE = 25;

export interface ShopRow {
  id: string;
  name: string;
  ownerName: string | null;
  /** The owner's login: 923001234567 or an email. */
  login: string | null;
  status: ShopStatus;
  /** Has paid at least once, so `lastDay` ends its paid time; false: its trial. */
  hasPaid: boolean;
  lastDay: string | null;
  daysLeft: number | null;
  lastOnlineAt: number | null;
  createdAt: number;
}

export interface ComputerRow {
  id: string;
  code: string;
  name: string;
  branchName: string | null;
  appVersion: string | null;
  lastOnlineAt: number | null;
  removed: boolean;
  /** The web app in a browser, not an installed till. */
  browser: boolean;
  /** Why the till can't send its work, and since when; null when it can. */
  syncProblem: string | null;
  syncProblemAt: number | null;
}
export type ComputerListRow = ComputerRow & { shopId: string; shopName: string; oldVersion: boolean };

export interface PaymentRow {
  id: string;
  shopId: string;
  shopName: string;
  amount: number;
  method: PaymentMethod;
  months: number;
  coversFrom: string;
  coversTo: string;
  note: string | null;
  adminName: string;
  createdAt: number;
  cancelled: boolean;
  /** Only the newest payment still standing can be cancelled. */
  canCancel: boolean;
}

/** Sync history every computer already has, so it could be cleaned. Only counted: nothing is deleted. */
export interface OldHistory {
  rows: number;
  bytes: number;
  /** Null until the first count. */
  checkedAt: number | null;
  /** The shops with the most, biggest first. */
  shops: { id: string; name: string; rows: number; bytes: number }[];
}

export interface ShopNote {
  id: string;
  text: string;
  adminName: string;
  createdAt: number;
}

export interface ActivityRow {
  id: string;
  at: number;
  adminName: string;
  summary: string;
  shopId: string | null;
  shopName: string | null;
}

export interface ShopDetail extends ShopRow {
  worksUntil: string | null;
  stoppedByHand: boolean;
  stopReason: string | null;
  /** What it pays each month (paisa); `ownPrice` when it isn't the usual price. */
  monthlyPrice: number;
  ownPrice: boolean;
  branches: number;
  computers: ComputerRow[];
  payments: PaymentRow[];
  notes: ShopNote[];
  activity: ActivityRow[];
}

export interface DueRow extends ShopRow {
  monthlyPrice: number;
}

export interface AdminHome {
  counts: Record<ShopStatus, number>;
  /** Shops that joined in the last 30 days. */
  joinedThisMonth: number;
  attention: (ShopRow & { why: "late" | "trialEnding" | "quiet" })[];
  newest: ShopRow[];
}

export interface AdminSettings {
  trialDays: number;
  warningDays: number;
  autoStop: boolean;
  /** Rupees. */
  monthlyPrice: number;
  howToPay: string;
  whatsApp: string;
}

export interface TeamMember extends AdminUser {
  /** They haven't opened their link yet. */
  invited: boolean;
  lastSeenAt: number | null;
  isYou: boolean;
}

/** A one-time link to send; `phone` (923001234567) when there is a number to send it to. */
export interface SendLink {
  url: string;
  phone: string | null;
  expiresAt: number;
}

/** What a till asked for ("Forgot PIN", no recovery code), read from the owner's message. */
export interface PinHelp {
  shopName: string;
  ownerName: string;
  till: string;
  askedAt: number;
  expiresAt: number;
  /** The shop, when it is online with us, with the owner's login on file. */
  shop: { id: string; login: string | null } | null;
}

/** `seen`: the last day the admin was looking at; refused if someone changed it meanwhile. */
type Seen = { shopId: string; seenLastDay: string | null };

/** Every call: what it takes and what it answers. */
export interface AdminCalls {
  session: { input: Record<string, never>; output: AdminSession };
  signIn: { input: { email: string; password: string; code: string }; output: AdminUser };
  signOut: { input: Record<string, never>; output: null };
  enrolStart: { input: EnrolProof; output: EnrolStart };
  /** Signed in at once; the backup codes are shown this one time. */
  enrolFinish: { input: EnrolFinishInput; output: { user: AdminUser; backupCodes: string[] } };

  home: { input: Record<string, never>; output: AdminHome };
  shopsList: {
    input: { status?: ShopStatus; search?: string; page: number };
    output: Page<ShopRow> & { counts: Record<ShopStatus, number> };
  };
  shopGet: { input: { shopId: string }; output: ShopDetail };
  shopStop: { input: { shopId: string; reason: string }; output: null };
  shopStart: { input: { shopId: string }; output: null };
  shopGiveDays: { input: Seen & { days: number }; output: null };
  /** Rupees per month; null: the usual price. */
  shopSetPrice: { input: { shopId: string; monthlyPrice: number | null }; output: null };
  noteAdd: { input: { shopId: string; text: string }; output: null };
  passwordLink: { input: { shopId: string }; output: SendLink };
  shopInvite: { input: { shopName: string; ownerName: string; login: string }; output: SendLink };

  /** `id` is made by the panel: the same payment sent twice is recorded once. Amount in rupees. */
  paymentAdd: {
    input: Seen & { id: string; amount: number; method: PaymentMethod; months: number; note?: string };
    output: { paidUntil: string };
  };
  /** What recording `months` now would pay for. */
  paymentPreview: { input: { shopId: string; months: number }; output: { from: string; to: string } };
  paymentCancel: { input: { paymentId: string }; output: null };
  paymentsList: { input: { page: number }; output: Page<PaymentRow> };
  paymentsDue: { input: { view: "late" | "soon"; page: number }; output: Page<DueRow> };
  paymentsTotals: {
    input: Record<string, never>;
    output: { receivedThisMonth: number; lateShops: number; lateAmount: number; soonShops: number };
  };

  computersList: {
    input: { search?: string; oldOnly?: boolean; page: number };
    output: Page<ComputerListRow> & { newest: string | null };
  };
  computerRemove: { input: { deviceId: string }; output: null };

  pinHelpRead: { input: { message: string }; output: PinHelp };
  /** `checked`: how the admin made sure it is the owner; kept in the activity. */
  pinHelpCode: { input: { message: string; checked: string }; output: { code: string } };

  activityList: { input: { page: number }; output: Page<ActivityRow> };

  teamList: { input: Record<string, never>; output: TeamMember[] };
  teamInvite: { input: { name: string; email: string; role: AdminRole }; output: SendLink };
  /** A new link for someone who lost their phone or password; their old ones stop working when they use it. */
  teamNewLink: { input: { adminId: string }; output: SendLink };
  teamSetRole: { input: { adminId: string; role: AdminRole }; output: null };
  teamRemove: { input: { adminId: string }; output: null };

  settingsGet: { input: Record<string, never>; output: AdminSettings };
  settingsSave: { input: AdminSettings; output: null };

  oldHistory: { input: Record<string, never>; output: OldHistory };
}
export type AdminCall = keyof AdminCalls;

/** What only an Admin may do; the rest is open to Support too. The server enforces it, the panel hides it. */
export const ADMIN_ONLY: ReadonlySet<AdminCall> = new Set<AdminCall>([
  "shopStop",
  "shopStart",
  "shopGiveDays",
  "shopSetPrice",
  "paymentAdd",
  "paymentPreview",
  "paymentCancel",
  "computerRemove",
  "teamList",
  "teamInvite",
  "teamNewLink",
  "teamSetRole",
  "teamRemove",
  "settingsSave",
]);

export const mayCall = (role: AdminRole, call: AdminCall) => role === "admin" || !ADMIN_ONLY.has(call);
