import * as React from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Building2, KeyRound, LogOut, Search } from "lucide-react";
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@business-suite/ui";
import { hasPermission } from "@business-suite/core/client";
import { useSessionStore } from "../lib/session-store";
import { NAV_ITEMS, SETTINGS_ITEM, type NavItem } from "../lib/nav-items";
import { useWorkingBranch } from "../lib/working-branch";
import { AlertsBell } from "./Alerts";
import { ConnectionBadge, ConnectionDot, ConnectionMenuSection, useConnectionSummary } from "./ConnectionStatus";
import { ChangePinModal } from "./PinDialogs";

/** An icon over its name. Tighter on short windows, so the whole menu fits a small laptop without scrolling. */
const ENTRY =
  "flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-micro text-white hover:bg-sidebar-hover [@media(max-height:740px)]:py-0.5 [@media(max-height:740px)]:leading-tight";
const ENTRY_ACTIVE = "bg-sidebar-active font-medium hover:bg-sidebar-active";
const DIVIDER = "my-1 w-10 border-sidebar-border [@media(max-height:740px)]:my-0.5";

const isUnder = (path: string, place: string) => path === place || path.startsWith(`${place}/`);

/** The side menu (desktop and tablets): search and alerts, the app's places, then settings and the account. */
export function SideMenu({ onSearch, hidden }: { onSearch: () => void; hidden: boolean }) {
  const { t } = useTranslation("common");
  const role = useSessionStore((s) => s.user?.role);
  const places = NAV_ITEMS.filter((item) => !item.openedFrom && hasPermission(role, item.permission));
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
  const searchLabel = `${t("palette.title")} (${shortcut})`;

  return (
    <nav
      className={cn("flex w-20 shrink-0 flex-col items-center bg-sidebar py-2 max-md:hidden print:hidden", hidden && "hidden")}
    >
      <div className="flex w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5">
        <div className="flex w-full shrink-0 justify-center">
          <button
            type="button"
            onClick={onSearch}
            aria-label={searchLabel}
            title={searchLabel}
            aria-keyshortcuts="Control+K Meta+K"
            className="flex h-9 flex-1 items-center justify-center rounded-lg text-white hover:bg-sidebar-hover"
          >
            <Search className="h-5 w-5" aria-hidden="true" />
          </button>
          <AlertsBell />
        </div>
        <hr className={DIVIDER} aria-hidden="true" />
        {places.map((item, i) => (
          <React.Fragment key={item.to}>
            {i > 0 && item.group !== places[i - 1]!.group && <hr className={DIVIDER} aria-hidden="true" />}
            <SideLink item={item} />
          </React.Fragment>
        ))}
      </div>
      <ConnectionBadge onlyProblems className="my-1" />
      <div className="w-full border-t border-sidebar-border px-1.5 pt-2">
        <SettingsMenu />
      </div>
    </nav>
  );
}

function SideLink({ item }: { item: NavItem }) {
  const { t } = useTranslation("nav");
  const { pathname } = useLocation();
  // Shift has no button of its own: POS stays lit while it is open.
  const onInnerPlace = NAV_ITEMS.some((inner) => inner.openedFrom === item.to && isUnder(pathname, inner.to));
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.shortLabelKey && t(item.labelKey)}
      className={({ isActive }) => cn(ENTRY, (isActive || onInnerPlace) && ENTRY_ACTIVE)}
    >
      <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {t(item.shortLabelKey ?? item.labelKey)}
    </NavLink>
  );
}

/** Everyone gets this menu (it holds Log out); only those who may change settings see "Shop settings" in it. */
function SettingsMenu() {
  const { t } = useTranslation(["nav", "common", "auth", "settings"]);
  const user = useSessionStore((s) => s.user);
  const logout = useSessionStore((s) => s.logout);
  const branch = useWorkingBranch();
  const connection = useConnectionSummary();
  const { pathname } = useLocation();
  const [changePinOpen, setChangePinOpen] = React.useState(false);
  if (!user) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(ENTRY, isUnder(pathname, SETTINGS_ITEM.to) && ENTRY_ACTIVE)}>
            <span className="relative">
              <SETTINGS_ITEM.icon className="h-5 w-5" aria-hidden="true" />
              {/* A problem shows as a badge above instead. */}
              {connection?.fine && <ConnectionDot fine className="absolute -end-1.5 -top-0.5 ring-2 ring-white" />}
            </span>
            {t("nav:settings")}
            {branch.name && <span className="max-w-full truncate text-sidebar-muted">{branch.name}</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <div className="px-3 pb-1 pt-2">
            <p className="truncate text-body font-medium text-neutral-900">{user.name}</p>
            <p className="truncate text-caption text-neutral-500">
              {branch.name ? t("common:branch.workingAt", { branch: branch.name }) : t(`settings:staff.roleLabels.${user.role}`)}
            </p>
          </div>
          <ConnectionMenuSection />
          <hr className="my-1 border-neutral-100" aria-hidden="true" />
          {hasPermission(user.role, SETTINGS_ITEM.permission) && (
            <DropdownMenuItem asChild>
              <Link to={SETTINGS_ITEM.to}>
                <SETTINGS_ITEM.icon className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                {t("nav:shopSettings")}
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setChangePinOpen(true)}>
            <KeyRound className="h-4 w-4 text-neutral-400" aria-hidden="true" />
            {t("auth:changePin.title")}
          </DropdownMenuItem>
          {branch.others.map((b) => (
            <DropdownMenuItem key={b.id} onSelect={() => branch.switchTo(b.id)}>
              <Building2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
              {t("common:branch.switchTo", { branch: b.name })}
            </DropdownMenuItem>
          ))}
          <hr className="my-1 border-neutral-100" aria-hidden="true" />
          <DropdownMenuItem onSelect={() => void logout()}>
            <LogOut className="h-4 w-4 text-neutral-400" aria-hidden="true" />
            {t("common:logOut")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePinModal open={changePinOpen} onClose={() => setChangePinOpen(false)} />
    </>
  );
}
