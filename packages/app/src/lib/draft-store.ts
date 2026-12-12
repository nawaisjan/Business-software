import * as React from "react";
import { create } from "zustand";

/**
 * In-progress work on a screen (the Sale/POS cart) that must survive navigating away and
 * back — leaving the Sale screen to check a customer's khata must not throw the bill away
 * (the Shopify POS / Square behaviour: the current cart is kept until it's saved or cleared).
 *
 * Keys are "<screen>.<field>", e.g. "sale.lines". Drafts belong to the signed-in user: they
 * are loaded at login, saved through window.api shortly after every change (so a restart or
 * power cut loses at most the last moment), and dropped from memory at logout — the next
 * cashier never sees someone else's cart (plans/research/drafts.md).
 */
interface DraftStore {
  values: Record<string, unknown>;
  setValue: (key: string, value: unknown) => void;
  /** Clears every draft field of one screen ("sale") or, with no argument, all drafts. */
  clear: (screen?: string) => void;
}

export const useDraftStore = create<DraftStore>((set) => ({
  values: {},
  setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  clear: (screen) =>
    set((s) => ({
      values: screen ? Object.fromEntries(Object.entries(s.values).filter(([k]) => !k.startsWith(`${screen}.`))) : {},
    })),
}));

type SetStateAction<T> = T | ((prev: T) => T);

/** Drop-in replacement for React.useState whose value lives in the draft store. */
export function useDraftState<T>(key: string, initial: T | (() => T)): [T, (action: SetStateAction<T>) => void] {
  const [fallback] = React.useState(initial);
  const hasValue = useDraftStore((s) => key in s.values);
  const stored = useDraftStore((s) => s.values[key]) as T;
  const value = hasValue ? stored : fallback;

  const fallbackRef = React.useRef(fallback);
  const setValue = React.useCallback(
    (action: SetStateAction<T>) => {
      const state = useDraftStore.getState();
      const prev = (key in state.values ? state.values[key] : fallbackRef.current) as T;
      const next = typeof action === "function" ? (action as (p: T) => T)(prev) : action;
      state.setValue(key, next);
    },
    [key],
  );

  return [value, setValue];
}

// ── Persistence (per signed-in user; see startDraftPersistence / stopDraftPersistence) ──

const SAVE_DELAY_MS = 300;
let persisting = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function saveNow(): Promise<void> {
  saveTimer = undefined;
  return window.api.saveDrafts(useDraftStore.getState().values).catch((err: unknown) => {
    // Never interrupt selling over a draft; the next change retries.
    console.error("Couldn't save drafts:", err);
  });
}

useDraftStore.subscribe((state, prev) => {
  if (!persisting || state.values === prev.values) return;
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
});

/** After login: restore this user's drafts, then save their changes from now on. */
export async function startDraftPersistence(): Promise<void> {
  let values: Record<string, unknown> = {};
  try {
    values = await window.api.loadDrafts();
  } catch (err) {
    console.error("Couldn't load drafts:", err);
  }
  // Changes to an old bill are never kept for later: after a restart or a new login, Sale starts empty.
  if (values["sale.replacing"]) values = Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith("sale.")));
  useDraftStore.setState({ values });
  persisting = true;
}

/** Before logout: write any pending change, then forget the drafts in memory (they stay saved). */
export async function stopDraftPersistence(): Promise<void> {
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    await saveNow();
  }
  persisting = false;
  useDraftStore.getState().clear();
}

// Closing the window inside the save delay: write it now (best effort).
window.addEventListener("pagehide", () => {
  if (persisting && saveTimer !== undefined) {
    clearTimeout(saveTimer);
    void saveNow();
  }
});
