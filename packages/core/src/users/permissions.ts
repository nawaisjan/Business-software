import type { UserRole } from "@business-suite/types";

/**
 * Every action that can be allowed or refused. Checked in the Electron main process (and
 * later the web server) on every call — hiding a button is only a convenience on top.
 * See plans/research/permissions.md for the reasoning behind the role defaults.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "sales.create",
  "sales.void", // void or edit (replace) a posted sale
  "sales.discount", // give a bill discount or sell below the item's price (not cashiers)
  "sales.collectPayment",
  "sales.return", // take goods back and refund (against the bill)
  "sales.returnWithoutReceipt", // refund when the customer has no bill (fraud-prone: owner/admin)
  "purchases.create",
  "purchases.view",
  "purchases.pay", // pay the supplier from cash/bank while entering a purchase, or take cash back on a return
  "expenses.create", // record money paid out for running the shop (cashier too: petty cash)
  "expenses.void", // reverse a wrong expense
  "shifts.manage", // start/close a till shift with cash counts (cashier too)
  "parties.view",
  "parties.manage",
  "parties.payments", // record You Got / You Gave
  "parties.correctPayments", // edit or delete a recorded payment
  "items.view",
  "items.manage",
  "inventory.adjust", // stock in/out and transfers
  "warehouses.manage",
  "costs.view", // purchase prices, margins, profit
  "accounts.manage",
  "reports.view",
  "settings.manage",
  "data.restore",
  "users.manage",
  "audit.view",
  "accounting.manage", // the books: chart of accounts, journal, trial balance, month lock
  "fbr.manage", // FBR Digital Invoicing: the shop's FBR keys and sending mode (owner only)
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const CASHIER: readonly Permission[] = [
  "dashboard.view",
  "sales.create",
  "sales.collectPayment",
  "sales.return",
  "expenses.create",
  "shifts.manage",
  "parties.view",
  "parties.manage",
  "parties.payments",
  "items.view",
];

/** Reads the books and reports; changes no money, stock or bills. */
const ACCOUNTANT: readonly Permission[] = [
  "dashboard.view",
  "purchases.view",
  "parties.view",
  "items.view",
  "costs.view",
  "reports.view",
  "audit.view",
  "accounting.manage",
];

/** The godown: purchases (on credit), items and stock; no sales, money, reports or settings. */
const STOCK_KEEPER: readonly Permission[] = [
  "purchases.create",
  "purchases.view",
  "parties.view",
  "parties.manage", // add a new supplier while entering a purchase
  "items.view",
  "items.manage",
  "inventory.adjust",
  "costs.view", // purchase prices are on every purchase bill
];

const ADMIN_EXCLUDED: readonly Permission[] = ["users.manage", "data.restore", "fbr.manage"];

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  admin: new Set(PERMISSIONS.filter((p) => !ADMIN_EXCLUDED.includes(p))),
  cashier: new Set(CASHIER),
  accountant: new Set(ACCOUNTANT),
  stock_keeper: new Set(STOCK_KEEPER),
};

/** Plain-language names used in "You don't have permission to …" messages. */
const PERMISSION_LABELS: Record<Permission, string> = {
  "dashboard.view": "view the dashboard",
  "sales.create": "make sales",
  "sales.void": "void or edit sales",
  "sales.discount": "give discounts or change prices",
  "sales.collectPayment": "collect payments on sales",
  "sales.return": "process returns",
  "sales.returnWithoutReceipt": "process returns without the bill",
  "purchases.create": "record purchases",
  "purchases.view": "view purchases",
  "purchases.pay": "pay suppliers from cash or bank",
  "expenses.create": "record expenses",
  "expenses.void": "void expenses",
  "shifts.manage": "start and close shifts",
  "parties.view": "view customers and suppliers",
  "parties.manage": "add customers and suppliers",
  "parties.payments": "record khata payments",
  "parties.correctPayments": "edit or delete khata payments",
  "items.view": "view items",
  "items.manage": "add or edit items",
  "inventory.adjust": "change or move stock",
  "warehouses.manage": "manage branches and godowns",
  "costs.view": "see costs and profit",
  "accounts.manage": "manage cash and bank accounts",
  "reports.view": "view reports",
  "settings.manage": "change settings",
  "data.restore": "restore a backup",
  "users.manage": "manage staff",
  "audit.view": "view the activity log",
  "accounting.manage": "manage the books",
  "fbr.manage": "set up FBR",
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].has(permission);
}

export class PermissionDeniedError extends Error {
  constructor(public readonly permission: Permission | "login" | "allBranches") {
    super(
      permission === "login"
        ? "Please log in to continue."
        : permission === "allBranches"
          ? "Only someone who works across all branches can do this. Ask the owner."
          : `You don't have permission to ${PERMISSION_LABELS[permission]}. Ask the owner.`,
    );
    this.name = "PermissionDeniedError";
  }
}

/** Throws unless someone is logged in and their role grants the permission. */
export function assertPermission(user: { role: UserRole } | null | undefined, permission: Permission): void {
  if (!user) throw new PermissionDeniedError("login");
  if (!hasPermission(user.role, permission)) throw new PermissionDeniedError(permission);
}

/**
 * Branch-wide actions (adding branches, moving tills, staff of other branches) need someone who
 * works across all branches: staff set to one branch (a Branch Manager too) are refused
 * (plans/research/branches.md).
 */
export function assertAllBranches(user: { branchId?: string | null } | null | undefined): void {
  if (!user) throw new PermissionDeniedError("login");
  if (user.branchId) throw new PermissionDeniedError("allBranches");
}

/**
 * What an action requires: "public" (no login, e.g. the login screen itself),
 * "authenticated" (anyone logged in) or a specific permission.
 */
export type AccessRule = "public" | "authenticated" | Permission;

/** The single access decision used by the main process (and later the web server). */
export function authorize(rule: AccessRule, user: { role: UserRole } | null | undefined): void {
  if (rule === "public") return;
  if (!user) throw new PermissionDeniedError("login");
  if (rule !== "authenticated") assertPermission(user, rule);
}

/** Strips purchase cost fields for users who may not see costs (e.g. cashiers at the POS). */
export function withoutCosts<T extends { purchasePrice?: number | null }>(item: T): T {
  const stripped: T & { averageCost?: number | null; stockValue?: number } = { ...item, purchasePrice: null };
  if ("averageCost" in stripped) stripped.averageCost = null;
  if ("stockValue" in stripped) stripped.stockValue = 0;
  return stripped;
}
