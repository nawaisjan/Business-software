import * as React from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { formatMoney } from "@business-suite/types";

/**
 * "Hide amounts" (QuickBooks' privacy eye): for a screen customers can see. Kept on this device
 * (desktop and browser), not synced; hides money only, counts and changes stay.
 */
interface HideAmounts {
  hidden: boolean;
  toggle: () => void;
}

export const useHideAmounts = create<HideAmounts>()(
  persist((set) => ({ hidden: false, toggle: () => set((s) => ({ hidden: !s.hidden })) }), {
    name: "bs.hide-amounts",
    partialize: ({ hidden }) => ({ hidden }),
  }),
);

const MASK = "Rs ••••••";

/** formatMoney, or a mask while amounts are hidden. */
export function useMoney() {
  const hidden = useHideAmounts((s) => s.hidden);
  return React.useCallback((paisa: number) => (hidden ? MASK : formatMoney(paisa)), [hidden]);
}
