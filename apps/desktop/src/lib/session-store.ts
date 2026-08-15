import { create } from "zustand";
import type { SafeUser } from "@business-suite/core";

interface SessionState {
  user: SafeUser | null;
  login: (user: SafeUser) => void;
  logout: () => void;
}

/**
 * Deliberately in-memory only, not persisted — relaunching the app requires logging
 * in again, matching how a shared shop terminal should behave (see brief §6, cashier
 * roles). This is a session, not "remember me."
 */
export const useSessionStore = create<SessionState>((set) => ({
  user: null,
  login: (user) => set({ user }),
  logout: () => set({ user: null }),
}));
