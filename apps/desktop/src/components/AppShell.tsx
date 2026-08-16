import * as React from "react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  Users,
  Package,
  Receipt,
  ShoppingCart,
  Wallet,
  BarChart3,
  Settings,
  LogOut,
  UserRound,
  ScanLine,
} from "lucide-react";
import { cn } from "@business-suite/ui";
import { useSessionStore } from "../lib/session-store";

const NAV_ITEMS = [
  { to: "/", labelKey: "home", icon: LayoutDashboard, end: true, ownerOnly: false },
  { to: "/parties", labelKey: "khata", icon: Users, ownerOnly: false },
  { to: "/items", labelKey: "items", icon: Package, ownerOnly: false },
  { to: "/sales", labelKey: "sale", icon: Receipt, ownerOnly: false },
  { to: "/pos", labelKey: "pos", icon: ScanLine, ownerOnly: false },
  { to: "/purchases", labelKey: "purchase", icon: ShoppingCart, ownerOnly: false },
  { to: "/cash-bank", labelKey: "cashBank", icon: Wallet, ownerOnly: false },
  // Reports and Settings are where staff management, backups, and business-wide
  // figures live — a cashier's nav stays Simple-mode-only (brief §6).
  { to: "/reports", labelKey: "reports", icon: BarChart3, ownerOnly: true },
  { to: "/settings", labelKey: "settings", icon: Settings, ownerOnly: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation(["nav", "common"]);
  const user = useSessionStore((s) => s.user);
  const logout = useSessionStore((s) => s.logout);
  const isOwnerOrAdmin = user?.role === "owner" || user?.role === "admin";
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.ownerOnly || isOwnerOrAdmin);

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <nav className="flex w-20 shrink-0 flex-col items-center bg-sidebar py-2 print:hidden">
        <div className="flex w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5">
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-white hover:bg-sidebar-hover",
                  isActive && "bg-sidebar-active font-medium hover:bg-sidebar-active",
                )
              }
            >
              <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="text-[0.6875rem] leading-tight">{t(`nav:${item.labelKey}`)}</span>
            </NavLink>
          ))}
        </div>
        {user && (
          <div className="flex w-full flex-col items-center gap-0.5 border-t border-sidebar-border px-1.5 pt-2">
            <div className="flex flex-col items-center gap-0.5 px-1 py-1 text-center text-white" title={user.name}>
              <UserRound className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate text-[0.6875rem] capitalize leading-tight text-sidebar-muted">
                {user.role}
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1 text-center text-white hover:bg-sidebar-hover"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-[0.6875rem] leading-tight">{t("common:logOut")}</span>
            </button>
          </div>
        )}
      </nav>
      <main className="flex-1 overflow-y-auto pb-6 pe-6 pt-6 ps-3">{children}</main>
    </div>
  );
}
