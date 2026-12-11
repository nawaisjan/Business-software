import { create } from "zustand";

/**
 * "Install app" on phones (plans/research/mobile-web.md): Chrome offers installing through a
 * `beforeinstallprompt` event we keep and fire from our own button; iPhones have no prompt, so
 * we show the Share → Add to Home Screen steps instead. Web only; the desktop app never sees it.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const useInstallPrompt = create<{ event: InstallPromptEvent | null }>(() => ({ event: null }));

/** Called once at start-up by the web app: the browser offers the prompt only early, once per page load. */
export function listenForInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    useInstallPrompt.setState({ event: e as InstallPromptEvent });
  });
  window.addEventListener("appinstalled", () => useInstallPrompt.setState({ event: null }));
}

/** Already opened from the home screen (installed). */
export const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPhone or iPad (iPadOS reports a Mac with a touch screen). */
export const isAppleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Shows the browser's install dialog; true when the person installed. */
export async function promptInstall(): Promise<boolean> {
  const event = useInstallPrompt.getState().event;
  if (!event) return false;
  await event.prompt();
  const { outcome } = await event.userChoice;
  // A prompt works once: the browser sends a new event if it may ask again.
  useInstallPrompt.setState({ event: null });
  return outcome === "accepted";
}
