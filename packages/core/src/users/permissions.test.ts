import { describe, it, expect } from "vitest";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  hasPermission,
  assertPermission,
  authorize,
  withoutCosts,
  PermissionDeniedError,
  type Permission,
} from "./permissions";

describe("permissions", () => {
  it("owner can do everything", async () => {
    for (const p of PERMISSIONS) expect(hasPermission("owner", p)).toBe(true);
  });

  it("admin can do everything except manage staff, restore backups and set up FBR (the shop's tax keys)", async () => {
    const denied = PERMISSIONS.filter((p) => !hasPermission("admin", p));
    expect(denied.sort()).toEqual(["data.restore", "fbr.manage", "users.manage"]);
  });

  it("cashier can sell, collect, take returns against a bill, record expenses, run shifts, view items and run the khata — nothing else", async () => {
    expect([...ROLE_PERMISSIONS.cashier].sort()).toEqual(
      [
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
      ].sort(),
    );
    const mustNot: Permission[] = [
      "sales.void",
      "sales.discount",
      "sales.returnWithoutReceipt",
      "expenses.void",
      "purchases.create",
      "parties.correctPayments",
      "items.manage",
      "inventory.adjust",
      "costs.view",
      "accounts.manage",
      "reports.view",
      "settings.manage",
      "data.restore",
      "users.manage",
      "audit.view",
    ];
    for (const p of mustNot) expect(hasPermission("cashier", p)).toBe(false);
  });

  it("accountant reads the books, reports, costs and the activity log; moves no money, stock or bills", async () => {
    expect([...ROLE_PERMISSIONS.accountant].sort()).toEqual([
      "accounting.manage",
      "audit.view",
      "costs.view",
      "dashboard.view",
      "items.view",
      "parties.view",
      "purchases.view",
      "reports.view",
    ]);
    expect(() => assertPermission({ role: "accountant" }, "sales.create")).toThrow(
      "You don't have permission to make sales. Ask the owner.",
    );
    expect(() => assertPermission({ role: "cashier" }, "accounting.manage")).toThrow(
      "You don't have permission to manage the books. Ask the owner.",
    );
  });

  it("stock keeper records purchases, keeps items, suppliers and stock; sells nothing, pays no one, sees no reports", async () => {
    expect([...ROLE_PERMISSIONS.stock_keeper].sort()).toEqual(
      [
        "purchases.create",
        "purchases.view",
        "parties.view",
        "parties.manage",
        "items.view",
        "items.manage",
        "inventory.adjust",
        "costs.view",
      ].sort(),
    );
    const mustNot: Permission[] = [
      "purchases.pay",
      "sales.create",
      "sales.void",
      "parties.payments",
      "expenses.create",
      "accounts.manage",
      "reports.view",
      "dashboard.view",
      "settings.manage",
      "users.manage",
    ];
    for (const p of mustNot) expect(hasPermission("stock_keeper", p)).toBe(false);
    expect(() => assertPermission({ role: "stock_keeper" }, "purchases.pay")).toThrow(
      "You don't have permission to pay suppliers from cash or bank. Ask the owner.",
    );
  });

  it("nobody logged in has no permissions", async () => {
    expect(hasPermission(null, "sales.create")).toBe(false);
    expect(hasPermission(undefined, "dashboard.view")).toBe(false);
  });

  it("assertPermission explains in plain words what is refused", async () => {
    expect(() => assertPermission({ role: "cashier" }, "sales.void")).toThrow(
      "You don't have permission to void or edit sales. Ask the owner.",
    );
    expect(() => assertPermission(null, "sales.create")).toThrow("Please log in to continue.");
    expect(() => assertPermission({ role: "owner" }, "sales.void")).not.toThrow();
  });

  describe("authorize (the access decision for every IPC call)", () => {
    it("public actions need no login", async () => {
      expect(() => authorize("public", null)).not.toThrow();
    });

    it("authenticated actions need someone logged in, any role", async () => {
      expect(() => authorize("authenticated", null)).toThrow(PermissionDeniedError);
      expect(() => authorize("authenticated", { role: "cashier" })).not.toThrow();
    });

    it("permission actions need the right role", async () => {
      expect(() => authorize("reports.view", { role: "cashier" })).toThrow(/view reports/);
      expect(() => authorize("reports.view", { role: "admin" })).not.toThrow();
      expect(() => authorize("users.manage", { role: "admin" })).toThrow(/manage staff/);
      expect(() => authorize("reports.view", null)).toThrow(/log in/);
    });
  });

  it("withoutCosts hides the purchase price and keeps everything else", async () => {
    const item = { id: "1", name: "Cup", salePrice: 50000, purchasePrice: 30000 };
    expect(withoutCosts(item)).toEqual({ id: "1", name: "Cup", salePrice: 50000, purchasePrice: null });
    expect(item.purchasePrice).toBe(30000); // original not mutated
  });
});
