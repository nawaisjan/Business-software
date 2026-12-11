import * as React from "react";
import { PHONE_QUERY } from "./use-media-query";

/*
 * Phones: the system Back button (Android, a swipe, the browser's Back) closes the open sheet or
 * dialog instead of leaving the page (plans/research/mobile-web.md). Each open one adds a history
 * entry on top of the page's own, marked with its depth; Back removes the newest and closes it.
 * Closing one with its own button steps back over its entry, so history stays as it was. The
 * router (HashRouter) sees the same location in those entries, so the page doesn't change.
 */
const PHONE_OR_TOUCH = `${PHONE_QUERY}, (pointer: coarse)`;
const KEY = "bsSheet";

const depthOf = (state: unknown): number => {
  const depth = (state as Record<string, unknown> | null)?.[KEY];
  return typeof depth === "number" ? depth : 0;
};

/** Open sheets by depth → how to close each. */
const sheets = new Map<number, () => void>();
let listening = false;
let pending = false;

function onBack() {
  const here = depthOf(window.history.state);
  for (const [depth, close] of sheets) if (depth > here) close();
  // The entry of a sheet whose form went on to another page (saved, then opened what it made): step over it.
  if (here > 0 && !sheets.has(here)) window.history.back();
}

/** After sheets close: step back over their entries. Not if a link in the sheet already moved on (no mark here then). */
function dropClosedEntries() {
  pending = false;
  const top = sheets.size ? Math.max(...sheets.keys()) : 0;
  const here = depthOf(window.history.state);
  if (here > top) window.history.go(top - here);
}

/** True while a sheet's own history entry is current: navigate with `replace` then, so Back skips the closed sheet. */
export function onSheetEntry(): boolean {
  return depthOf(window.history.state) > 0;
}

/** Lets Back close this sheet or dialog on phones and touch screens. */
export function useBackCloses(open: boolean, close: () => void) {
  const closeRef = React.useRef(close);
  closeRef.current = close;
  React.useEffect(() => {
    if (!open || !window.matchMedia(PHONE_OR_TOUCH).matches) return;
    if (!listening) {
      window.addEventListener("popstate", onBack);
      listening = true;
    }
    const here = depthOf(window.history.state);
    const depth = here + 1;
    window.history.pushState({ ...(window.history.state ?? {}), [KEY]: depth }, "");
    sheets.set(depth, () => closeRef.current());
    return () => {
      sheets.delete(depth);
      // Once per batch: a form and its confirm can close together.
      if (!pending) {
        pending = true;
        queueMicrotask(dropClosedEntries);
      }
    };
  }, [open]);
}
