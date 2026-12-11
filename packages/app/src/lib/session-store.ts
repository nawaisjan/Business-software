import { create } from "zustand";
import { startDraftPersistence, stopDraftPersistence } from "./draft-store";
import type { SafeUser } from "@business-suite/core";

interface SessionState {
  user: SafeUser | null;
  login: (user: SafeUser) => Promise<void>;
  logout: () => Promise<void>;
  /** The server already ended the session (web: logged out elsewhere or idle too long): back to the login screen. */
  sessionEnded: () => void;
}

/**
 * Deliberately in-memory only, not persisted — relaunching the app requires logging
 * in again, matching how a shared shop terminal should behave (see brief §6, cashier
 * roles). This is a session, not "remember me."
 */
export const useSessionStore = create<SessionState>((set, get) => ({
  user: null,
  // Drafts load before the app opens, so a restored cart is there on the first render.
  login: async (user) => {
    await startDraftPersistence();
    set({ user });
  },
  logout: async () => {
    // The next person at this till must never see the previous cashier's open cart; this
    // user's own cart is saved first and comes back at their next login.
    await stopDraftPersistence();
    set({ user: null });
    // The main process enforces permissions with its own session; end it too.
    await window.api.logout();
  },
  sessionEnded: () => {
    if (!get().user) return;
    set({ user: null });
    void stopDraftPersistence();
  },
}));
