import { create } from "zustand";
import { persist } from "zustand/middleware";

export type PosView = "grid" | "list";

/** How this till shows the register: kept on this device (desktop and browser), not synced. */
interface PosPrefs {
  view: PosView;
  sounds: boolean;
  setView: (view: PosView) => void;
  setSounds: (sounds: boolean) => void;
}

export const usePosPrefs = create<PosPrefs>()(
  persist(
    (set) => ({
      view: "grid",
      sounds: true,
      setView: (view) => set({ view }),
      setSounds: (sounds) => set({ sounds }),
    }),
    { name: "bs.pos-prefs", partialize: ({ view, sounds }) => ({ view, sounds }) },
  ),
);
