import * as React from "react";
import { useLocation } from "react-router-dom";
import { cn } from "@business-suite/ui";
import { AppCommandPalette, usePaletteHotkey } from "./AppCommandPalette";
import { ClockBanner, OfflineBanner, SyncReminder } from "./ConnectionStatus";
import { UpdateBanner } from "./UpdateBanner";
import { useIsFullScreen } from "../lib/full-screen";
import { ShopBanner } from "./ShopBanner";
import { PhoneTabBar, PhoneTopBar, QuickAddButton, usePhoneTabsShown, useQuickAddShown } from "./PhoneNav";
import { SideMenu } from "./SideMenu";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  usePaletteHotkey(paletteOpen, setPaletteOpen);
  const fullScreen = useIsFullScreen();
  // Phones (plans/research/mobile-web.md): a top bar, tabs and "+" instead of the side menu.
  const tabsShown = usePhoneTabsShown(fullScreen);
  const quickAddShown = useQuickAddShown(tabsShown);
  const main = usePageScroll();

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden md:flex-row">
      {!fullScreen && <PhoneTopBar onSearch={() => setPaletteOpen(true)} />}
      {/* Full screen (the register): the menu steps aside so the screen is all selling. */}
      <SideMenu hidden={fullScreen} onSearch={() => setPaletteOpen(true)} />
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
          <ClockBanner />
          {!fullScreen && <SyncReminder />}
          {!fullScreen && <ShopBanner />}
          {children}
        </main>
        {quickAddShown && <QuickAddButton />}
      </div>
      {tabsShown && <PhoneTabBar />}
      <AppCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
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
