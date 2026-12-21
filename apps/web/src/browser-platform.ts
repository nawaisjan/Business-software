import { DEFAULT_DEVICE_SETTINGS, MAX_PICTURE_BYTES, PICTURE_TOO_LARGE, isWhatsAppLink } from "@business-suite/core/client";
import type { CompleteOnboardingInput, CompleteOnboardingResult } from "@business-suite/core";
import type {
  LinkApproveInput,
  PairingCode,
  PairingCodeInput,
  PrinterInfo,
  ScannerPushInput,
  ScannerPushResult,
  ScannerReceive,
  ScannerSession,
  ShopStanding,
  SyncStatus,
} from "@business-suite/api";
import type { PlatformChannel } from "@business-suite/api/service";

/**
 * The calls that belong to the computer rather than the shop's data (plans/research/web-app.md),
 * answered in the browser instead of by the server:
 * - pictures come from the browser's file chooser;
 * - "Save PDF" and printing use the print dialog (it has "Save as PDF");
 * - only WhatsApp share links open, in a new tab;
 * - printers, the cash drawer and backups belong to the shop's computer: Settings hides them on
 *   the web, and the server keeps the data;
 * - creating the shop is the sign-up (the login and password typed before the setup wizard);
 * - a code for a new till, approving a computer's QR code, and a phone as the scanner go straight to
 *   the server (the browser is always online).
 */
export function createBrowserPlatform(account: {
  signUp: (input: CompleteOnboardingInput) => Promise<CompleteOnboardingResult>;
  createPairingCode: (input: PairingCodeInput) => Promise<PairingCode>;
  approveLink: (input: LinkApproveInput) => Promise<void>;
  standing: () => Promise<ShopStanding>;
  startPhoneScanner: () => Promise<ScannerSession>;
  receivePhoneScans: (id: string) => Promise<ScannerReceive>;
  stopPhoneScanner: (id: string) => Promise<void>;
  sendPhoneScan: (input: ScannerPushInput) => Promise<ScannerPushResult>;
}) {
  const onlyOnComputer = () => Promise.reject(new Error("This works on the shop's computer, not in the browser."));
  const handlers: Record<PlatformChannel, (...args: never[]) => Promise<unknown>> = {
    onboardingComplete: account.signUp,
    imagesPick: pickPicture,
    documentSavePdf: async () => {
      window.print();
      return null;
    },
    shellOpenExternal: async (url: string) => {
      if (!isWhatsAppLink(url)) throw new Error("Only WhatsApp share links can be opened.");
      window.open(url, "_blank", "noopener,noreferrer");
    },
    devicesGetSettings: async () => DEFAULT_DEVICE_SETTINGS,
    devicesListPrinters: async (): Promise<PrinterInfo[]> => [],
    devicesSaveSettings: onlyOnComputer,
    devicesPrint: onlyOnComputer,
    devicesOpenDrawer: onlyOnComputer,
    settingsBackupNow: onlyOnComputer,
    settingsRestoreBackup: onlyOnComputer,
    settingsBackupStatus: onlyOnComputer,
    settingsOpenBackupsFolder: onlyOnComputer,
    // The browser always loads the newest web app.
    appUpdateStatus: async () => ({ state: "none" }) as const,
    appUpdateInstall: onlyOnComputer,
    shopStanding: account.standing,
    // The browser works on the server itself: nothing to sync, so no badge.
    syncStatus: async () => BROWSER_SYNC,
    syncNow: async () => BROWSER_SYNC,
    syncGoOnline: onlyOnComputer,
    syncStop: onlyOnComputer,
    syncJoin: onlyOnComputer,
    syncCreatePairingCode: account.createPairingCode,
    syncLinkStart: onlyOnComputer,
    syncLinkCheck: onlyOnComputer,
    syncLinkApprove: account.approveLink,
    scannerStart: account.startPhoneScanner,
    scannerReceive: account.receivePhoneScans,
    scannerStop: account.stopPhoneScanner,
    scannerPush: account.sendPhoneScan,
  };
  return handlers as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

const BROWSER_SYNC: SyncStatus = {
  mode: "browser",
  state: "synced",
  waiting: 0,
  lastSyncedAt: null,
  failure: null,
  upload: null,
  download: null,
  message: null,
  received: 0,
  server: "",
};

/** The file chooser, limited to the picture types the desktop accepts; resolves `{ cancelled }` if closed. */
function pickPicture(): Promise<{ dataUrl: string } | { cancelled: true }> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.addEventListener("cancel", () => resolve({ cancelled: true }));
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return resolve({ cancelled: true });
      if (file.size > MAX_PICTURE_BYTES) return reject(new Error(PICTURE_TOO_LARGE));
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: String(reader.result) });
      reader.onerror = () => reject(new Error("Couldn't read that picture. Try another one."));
      reader.readAsDataURL(file);
    });
    input.click();
  });
}
