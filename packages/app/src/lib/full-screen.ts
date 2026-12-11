import * as React from "react";

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

/**
 * Whether the app fills the whole screen (the register's "Full screen"). Uses the page's own
 * full-screen mode, so it works the same in the desktop app and the browser, and Esc leaves it.
 */
export function useIsFullScreen(): boolean {
  return React.useSyncExternalStore(subscribe, () => !!document.fullscreenElement);
}

export async function setFullScreen(on: boolean): Promise<void> {
  if (on === !!document.fullscreenElement) return;
  if (on) await document.documentElement.requestFullscreen();
  else await document.exitFullscreen();
}
