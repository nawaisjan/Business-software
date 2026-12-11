import * as React from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookUser, LayoutDashboard, Menu, Package, Plus, Receipt, ScanLine, Search, type LucideIcon } from "lucide-react";
import { BAND, BottomSheet, cn } from "@business-suite/ui";
import { hasPermission, type Permission } from "@business-suite/core/client";
import { useSessionStore } from "../lib/session-store";
import { usePageBar } from "../lib/page-bar";
import { BackLink } from "./BackLink";
import { useSheetNavigate } from "../lib/sheet-navigate";
import { ConnectionBadge } from "./ConnectionStatus";
import { AlertsBell } from "./Alerts";
import { QUICK_ACTIONS } from "./AppCommandPalette";

/**
 * The phone's app frame (plans/research/mobile-web.md): a top bar in the shop's colour, five tabs at the bottom
 * and a "+" for creating things. Below the md breakpoint only; tablets and desktops keep the side
 * menu. Tabs are places, "+" is actions (Apple and Material guidance).
 */

type Tab = { to: string; labelKey: string; icon: LucideIcon; permission: Permission | null; match: (path: string) => boolean };

const HOME_TAB: Tab = { to: "/", labelKey: "home", icon: LayoutDashboard, permission: "dashboard.view", match: (p) => p === "/" };
// Without the owner's Home (a cashier), the register takes its place.
const POS_TAB: Tab = {
  to: "/pos",
  labelKey: "pos",
  icon: ScanLine,
  permission: "sales.create",
  match: (p) => p.startsWith("/pos"),
};
const TABS: Tab[] = [
  {
    to: "/customers",
    labelKey: "khata",
    icon: BookUser,
    permission: "parties.view",
    match: (p) => /^\/(customers|suppliers|parties)(\/|$)/.test(p),
  },
  {
    to: "/sales",
    labelKey: "sales",
    icon: Receipt,
    permission: "sales.create",
    match: (p) => /^\/(sales|returns)(\/|$)/.test(p),
  },
  { to: "/items", labelKey: "items", icon: Package, permission: "items.view", match: (p) => p.startsWith("/items") },
];
const MORE_TAB: Tab = { to: "/more", labelKey: "more", icon: Menu, permission: null, match: () => false };

/** The tabs this person may open, Home (or the register) first and More last. */
function usePhoneTabs(): Tab[] {
  const role = useSessionStore((s) => s.user?.role);
  const can = (tab: Tab) => tab.permission === null || hasPermission(role, tab.permission);
  return [can(HOME_TAB) ? HOME_TAB : POS_TAB, ...TABS, MORE_TAB].filter(can);
}

/** A text field has the cursor: the on-screen keyboard is up, so the bottom bars step aside. */
function useTyping(): boolean {
  const [typing, setTyping] = React.useState(false);
  React.useEffect(() => {
    const update = () => {
      const el = document.activeElement as HTMLElement | null;
      const typable =
        !!el &&
        (el.isContentEditable ||
          el.tagName === "TEXTAREA" ||
          (el.tagName === "INPUT" &&
            !/^(checkbox|radio|button|submit|reset|range|color|file)$/.test((el as HTMLInputElement).type)));
      setTyping(typable);
    };
    // After a blur the next field may take the cursor at once: check once focus has settled.
    const later = () => setTimeout(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return typing;
}

/** Whether the tab bar and "+" show: top-level pages only (an inner page has a back arrow), not while typing. */
export function usePhoneTabsShown(hidden: boolean): boolean {
  const back = usePageBar((s) => s.back);
  const typing = useTyping();
  return !hidden && !back && !typing;
}

/** "+" on the tab pages, but not on More (a menu of places) or the register (its own bill bar is there). */
export function useQuickAddShown(tabsShown: boolean): boolean {
  const { pathname } = useLocation();
  return tabsShown && pathname !== MORE_TAB.to && pathname !== POS_TAB.to;
}

/** Back arrow (inner pages), the page title, connection, alerts and search, on the brand colour. */
export function PhoneTopBar({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation("common");
  const { title, back } = usePageBar();
  return (
    <header
      className={cn(
        "flex shrink-0 items-center gap-1 px-2 pb-1 pt-[max(0.25rem,env(safe-area-inset-top))] md:hidden print:hidden",
        BAND.accent,
      )}
    >
      {back && <BackLink light {...back} />}
      <h1 className={cn("min-w-0 flex-1 truncate text-[1.125rem] font-semibold", !back && "ps-2")}>{title}</h1>
      <ConnectionBadge inBar />
      <AlertsBell inBar />
      <button
        type="button"
        aria-label={t("palette.title")}
        onClick={onSearch}
        className="flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/15"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
      </button>
    </header>
  );
}

/** The five places, at the bottom of the screen. */
export function PhoneTabBar() {
  const { t } = useTranslation("nav");
  const tabs = usePhoneTabs();
  const { pathname } = useLocation();
  // Anything not under a tab (Purchase, Reports, Settings…) is reached from More, so More lights up.
  const current = tabs.find((tab) => tab.match(pathname)) ?? MORE_TAB;
  return (
    <nav
      aria-label={t("tabs")}
      className="flex shrink-0 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      {tabs.map((tab) => {
        const active = tab === current;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-micro",
              active ? "font-semibold text-accent-700" : "text-neutral-500",
            )}
          >
            <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-accent-50")}>
              <tab.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="max-w-full truncate px-1">{t(tab.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

const FAB_CLASS =
  "absolute bottom-4 end-4 z-20 flex h-14 items-center justify-center gap-2 bg-accent-600 text-white shadow-overlay hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 md:hidden print:hidden";

/**
 * The floating button: the page's own ("+ Add customer" on Khata, as khata apps do), else "+", a
 * sheet of the things an owner creates on the go (new sale, expense, customer…).
 */
export function QuickAddButton() {
  const { t } = useTranslation(["common", "nav"]);
  const role = useSessionStore((s) => s.user?.role);
  const pageAction = usePageBar((s) => s.action);
  const [open, setOpen] = React.useState(false);
  const navigate = useSheetNavigate();
  const actions = QUICK_ACTIONS.filter((a) => hasPermission(role, a.permission));
  if (pageAction) {
    return (
      <button
        type="button"
        onClick={pageAction.onClick}
        disabled={pageAction.disabled}
        className={cn(FAB_CLASS, "rounded-full pe-6 ps-5 text-body font-semibold disabled:bg-neutral-300 disabled:shadow-none")}
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
        {pageAction.label}
      </button>
    );
  }
  if (actions.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("common:quickAdd.open")}
        className={cn(FAB_CLASS, "w-14 rounded-2xl")}
      >
        <Plus className="h-6 w-6" aria-hidden="true" />
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={t("common:quickAdd.title")}>
        <ul className="flex flex-col pb-2">
          {actions.map((action) => (
            <li key={action.id}>
              <Link
                to={action.to}
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  navigate(action.to);
                }}
                className="flex min-h-[3.25rem] items-center gap-3 rounded-xl px-3 text-body text-neutral-900 hover:bg-neutral-100"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-50 text-accent-700">
                  <action.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                {t(`${action.ns}:${action.labelKey}`)}
              </Link>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );
}

/** Home on phones: the four most used of the "+" actions as tiles, one tap away (khata apps open on these). */
export function QuickTiles() {
  const { t } = useTranslation(["common"]);
  const role = useSessionStore((s) => s.user?.role);
  const actions = QUICK_ACTIONS.filter((a) => hasPermission(role, a.permission)).slice(0, 4);
  if (actions.length === 0) return null;
  return (
    <nav aria-label={t("common:quickAdd.title")} className="grid grid-cols-4 gap-2 md:hidden print:hidden">
      {actions.map((action) => (
        <Link
          key={action.id}
          to={action.to}
          className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200 bg-white px-1 py-3 text-center text-caption font-medium leading-tight text-neutral-800 active:bg-neutral-100"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-50 text-accent-700">
            <action.icon className="h-5 w-5" aria-hidden="true" />
          </span>
          {t(`${action.ns}:${action.labelKey}`)}
        </Link>
      ))}
    </nav>
  );
}
