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
  PanelLeftClose,
  PanelLeftOpen,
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

const SIDEBAR_COLLAPSED_KEY = "business-suite:sidebar-collapsed";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation(["nav", "common"]);
  const user = useSessionStore((s) => s.user);
  const logout = useSessionStore((s) => s.logout);
  const isOwnerOrAdmin = user?.role === "owner" || user?.role === "admin";
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.ownerOnly || isOwnerOrAdmin);

  const [collapsed, setCollapsed] = React.useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage can be unavailable (e.g. private browsing equivalents) — the
      // toggle still works for the session, it just won't be remembered.
    }
  }, [collapsed]);

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <nav
        className={cn(
          "flex shrink-0 flex-col border-e border-sidebar-border bg-sidebar py-4 transition-[width] duration-150 print:hidden",
          collapsed ? "w-16" : "w-56",
        )}
      >
        <div className={cn("mb-4 flex items-center", collapsed ? "justify-center px-2" : "justify-between px-4")}>
          {!collapsed && <span className="truncate text-headline text-white">{t("common:appName")}</span>}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={t(collapsed ? "common:expandSidebar" : "common:collapseSidebar")}
            title={t(collapsed ? "common:expandSidebar" : "common:collapseSidebar")}
            className="shrink-0 rounded p-1.5 text-sidebar-muted hover:bg-sidebar-hover hover:text-white"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-1 px-2">
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={collapsed ? t(`nav:${item.labelKey}`) : undefined}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded px-3 py-2 text-body text-white hover:bg-sidebar-hover",
                  collapsed && "justify-center px-2",
                  isActive && "bg-sidebar-active font-medium hover:bg-sidebar-active",
                )
              }
            >
              <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              {!collapsed && t(`nav:${item.labelKey}`)}
            </NavLink>
          ))}
        </div>
        {user && (
          <div
            className={cn(
              "flex items-center gap-2 border-t border-sidebar-border pt-3",
              collapsed ? "justify-center px-2" : "px-4",
            )}
          >
            <UserRound className="h-5 w-5 shrink-0 text-sidebar-muted" aria-hidden="true" />
            {!collapsed && (
              <div className="flex-1 overflow-hidden">
                <div className="truncate text-body text-white">{user.name}</div>
                <div className="text-caption capitalize text-sidebar-muted">{user.role}</div>
              </div>
            )}
            <button
              type="button"
              onClick={logout}
              aria-label={t("common:logOut")}
              title={collapsed ? t("common:logOut") : undefined}
              className="shrink-0 rounded p-1.5 text-sidebar-muted hover:bg-sidebar-hover hover:text-white"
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
