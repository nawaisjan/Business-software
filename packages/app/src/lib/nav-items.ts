import {
  LayoutDashboard,
  Truck,
  Users,
  Package,
  Receipt,
  ShoppingCart,
  Wallet,
  BarChart3,
  Settings,
  ScanLine,
  HandCoins,
  Clock,
} from "lucide-react";
import type { Permission } from "@business-suite/core/client";

/** The app's places: the side menu (desktop, tablets), the phone's tabs and its More page. */
// Each entry shows only if the user's role grants its permission — the same map the main
// process enforces (core/users/permissions.ts), so the menu never offers a refused action.
// In the order of a shop's day: sell to customers, then buy and stock, then money and review (a
// line between groups). Settings sits at the bottom with the account.
export type NavItem = {
  to: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  permission: Permission;
  group: number;
  /** Opened from this place (its path) on the side menu, so it has no button of its own there. */
  openedFrom?: string;
  /** A shorter name for the narrow side menu. */
  shortLabelKey?: string;
};
export const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    labelKey: "home",
    icon: LayoutDashboard,
    end: true,
    permission: "dashboard.view",
    group: 1,
  },
  {
    to: "/pos",
    labelKey: "pos",
    icon: ScanLine,
    permission: "sales.create",
    group: 1,
  },
  {
    to: "/sales",
    labelKey: "sale",
    icon: Receipt,
    permission: "sales.create",
    group: 1,
  },
  {
    to: "/shift",
    labelKey: "shift",
    icon: Clock,
    permission: "shifts.manage",
    group: 1,
    openedFrom: "/pos",
  },
  {
    to: "/customers",
    labelKey: "customers",
    icon: Users,
    permission: "parties.view",
    group: 1,
  },
  {
    to: "/suppliers",
    labelKey: "suppliers",
    icon: Truck,
    permission: "parties.view",
    group: 2,
  },
  {
    to: "/items",
    labelKey: "items",
    icon: Package,
    permission: "items.view",
    group: 2,
  },
  {
    to: "/purchases",
    labelKey: "purchase",
    icon: ShoppingCart,
    permission: "purchases.view",
    group: 2,
  },
  {
    to: "/expenses",
    labelKey: "expenses",
    icon: HandCoins,
    permission: "expenses.create",
    group: 3,
  },
  {
    to: "/cash-bank",
    labelKey: "cashBank",
    shortLabelKey: "cash",
    icon: Wallet,
    permission: "accounts.manage",
    group: 3,
  },
  {
    to: "/reports",
    labelKey: "reports",
    icon: BarChart3,
    permission: "reports.view",
    group: 3,
  },
];
export const SETTINGS_ITEM: NavItem = {
  to: "/settings",
  labelKey: "settings",
  icon: Settings,
  permission: "settings.manage",
  group: 4,
};
