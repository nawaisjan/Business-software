import * as React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LogOut, UserRound, Search, KeyRound, Building2 } from "lucide-react";
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@business-suite/ui";
import { hasPermission } from "@business-suite/core/client";
import { useSessionStore } from "../lib/session-store";
import { AppCommandPalette, usePaletteHotkey } from "./AppCommandPalette";
import { ConnectionBadge, OfflineBanner } from "./ConnectionStatus";
import { AlertsBell } from "./Alerts";
import { UpdateBanner } from "./UpdateBanner";
import { ChangePinModal } from "./PinDialogs";
import { useIsFullScreen } from "../lib/full-screen";
import { NAV_ITEMS, SETTINGS_ITEM, type NavItem } from "../lib/nav-items";
import { useWorkingBranch } from "../lib/working-branch";
import { PhoneTabBar, PhoneTopBar, QuickAddButton, usePhoneTabsShown, useQuickAddShown } from "./PhoneNav";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation(["nav", "common", "auth"]);
  const user = useSessionStore((s) => s.user);
  const logout = useSessionStore((s) => s.logout);
  const visibleNavItems = NAV_ITEMS.filter((item) => hasPermission(user?.role, item.permission));
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  usePaletteHotkey(paletteOpen, setPaletteOpen);
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
  const branch = useWorkingBranch();

  const [changePinOpen, setChangePinOpen] = React.useState(false);
  const fullScreen = useIsFullScreen();
  // Phones (plans/research/mobile-web.md): a top bar, tabs and "+" instead of the side menu.
  const tabsShown = usePhoneTabsShown(fullScreen);
  const quickAddShown = useQuickAddShown(tabsShown);
  const main = usePageScroll();

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden md:flex-row">
      {!fullScreen && <PhoneTopBar onSearch={() => setPaletteOpen(true)} />}
      <nav
        className={cn(
          "flex w-20 shrink-0 flex-col items-center bg-sidebar py-2 max-md:hidden print:hidden",
          // Full screen (the register): the menu steps aside so the screen is all selling.
          fullScreen && "hidden",
        )}
      >
        <div className="flex w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title={`${t("common:palette.title")} (${shortcut})`}
            aria-keyshortcuts="Control+K Meta+K"
            className="mb-1 flex w-full flex-col items-center gap-0.5 rounded-lg border-b border-sidebar-border px-1 pb-2 pt-1.5 text-center text-white hover:bg-sidebar-hover [@media(max-height:900px)]:pb-1 [@media(max-height:900px)]:pt-0.5"
          >
            <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-micro">{t("common:palette.openHint")}</span>
          </button>
          <AlertsBell />
          {visibleNavItems.map((item, i) => (
            <React.Fragment key={item.to}>
              {i > 0 && item.group !== visibleNavItems[i - 1]!.group && (
                <hr className="my-1 w-10 border-sidebar-border [@media(max-height:900px)]:my-0.5" aria-hidden="true" />
              )}
              <SideLink item={item} />
            </React.Fragment>
          ))}
        </div>
        <ConnectionBadge className="mb-1" />
        {user && (
          <div className="flex w-full flex-col items-center gap-0.5 border-t border-sidebar-border px-1.5 pt-2">
            {hasPermission(user.role, SETTINGS_ITEM.permission) && <SideLink item={SETTINGS_ITEM} />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t("common:account.menuFor", { name: user.name })}
                  className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1 text-center text-white hover:bg-sidebar-hover [@media(max-height:900px)]:py-0.5"
                >
                  <UserRound className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate text-micro text-sidebar-muted">
                    {branch.name ?? t(`settings:staff.roleLabels.${user.role}`)}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <p className="truncate px-2 py-1.5 text-caption font-medium text-neutral-500">{user.name}</p>
                {branch.name && (
                  <p className="flex items-center gap-1.5 truncate px-2 pb-1.5 text-caption text-neutral-500">
                    <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t("common:branch.workingAt", { branch: branch.name })}
                  </p>
                )}
                {branch.others.map((b) => (
                  <DropdownMenuItem key={b.id} onSelect={() => branch.switchTo(b.id)}>
                    <Building2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                    {t("common:branch.switchTo", { branch: b.name })}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => setChangePinOpen(true)}>
                  <KeyRound className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  {t("auth:changePin.title")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1 text-center text-white hover:bg-sidebar-hover [@media(max-height:900px)]:py-0.5"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-micro">{t("common:logOut")}</span>
            </button>
          </div>
        )}
      </nav>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <main
          ref={main.ref}
          onScroll={main.onScroll}
          className={cn(
            "flex-1 overflow-y-auto overscroll-contain p-4 md:pb-6 md:pe-6 md:pt-6 md:ps-3 print:p-0",
            // Room under the last card for the "+" button.
            quickAddShown && "max-md:pb-24",
          )}
        >
          <OfflineBanner />
          <UpdateBanner />
          {children}
        </main>
        {quickAddShown && <QuickAddButton />}
      </div>
      {tabsShown && <PhoneTabBar />}
      <AppCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ChangePinModal open={changePinOpen} onClose={() => setChangePinOpen(false)} />
    </div>
  );
}

/** One entry of the side menu. */
function SideLink({ item }: { item: NavItem }) {
  const { t } = useTranslation("nav");
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          "flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-white hover:bg-sidebar-hover [@media(max-height:900px)]:py-0.5",
          isActive && "bg-sidebar-active font-medium hover:bg-sidebar-active",
        )
      }
    >
      <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-micro [@media(max-height:900px)]:leading-tight">{t(item.labelKey)}</span>
    </NavLink>
  );
}

/**
 * The page scrolls inside <main>, so the browser can't keep each page's place: a new page opens at
 * the top, and Back returns to where you were (a long khata list, then a customer, then back).
 */
function usePageScroll() {
  const ref = React.useRef<HTMLElement>(null);
  const { key } = useLocation();
  const places = React.useRef(new Map<string, number>());
  React.useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = places.current.get(key) ?? 0;
  }, [key]);
  const onScroll = (e: React.UIEvent<HTMLElement>) => places.current.set(key, e.currentTarget.scrollTop);
  return { ref, onScroll };
}
