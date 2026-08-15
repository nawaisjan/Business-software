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
      <nav className="flex w-56 shrink-0 flex-col border-e border-neutral-200 bg-white py-4 print:hidden">
        <div className="mb-4 px-4 text-headline text-neutral-900">{t("common:appName")}</div>
        <div className="flex flex-1 flex-col gap-1 px-2">
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded px-3 py-2 text-body text-neutral-700 hover:bg-neutral-100",
                  isActive && "bg-accent-50 font-medium text-accent-700 hover:bg-accent-50",
                )
              }
            >
              <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              {t(`nav:${item.labelKey}`)}
            </NavLink>
          ))}
        </div>
        {user && (
          <div className="flex items-center gap-2 border-t border-neutral-200 px-4 pt-3">
            <UserRound className="h-5 w-5 shrink-0 text-neutral-400" aria-hidden="true" />
            <div className="flex-1 overflow-hidden">
              <div className="truncate text-body text-neutral-900">{user.name}</div>
              <div className="text-caption capitalize text-neutral-500">{user.role}</div>
            </div>
            <button
              type="button"
              onClick={logout}
              aria-label={t("common:logOut")}
              className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </nav>
      <main className="flex-1 overflow-y-auto p-6">{children}</main>
    </div>
  );
}
