import * as React from "react";

/** Whether a CSS media query matches, kept up to date as the window resizes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return React.useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Below Tailwind's md breakpoint: the phone frame (plans/research/mobile-web.md). Styling uses `max-md:`; this is for what a class can't express. */
export const PHONE_QUERY = "(max-width: 767.98px)";

export function useIsPhone(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
