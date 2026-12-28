import { ipcMain, shell, type IpcMainInvokeEvent } from "electron";
import type { DbClient } from "@business-suite/db";
import {
  getOnboardingStatus,
  completeOnboarding,
  withTransaction,
  isWhatsAppLink,
  type CompleteOnboardingInput,
  type DeviceSettingsInput,
} from "@business-suite/core";
import {
  API_CHANNELS,
  type ChannelName,
  type GoOnlineInput,
  type JoinShopInput,
  type PairingCodeInput,
  type SilentPrintOptions,
} from "@business-suite/api";
import { createService, type PlatformHandlers, type Session } from "@business-suite/api/service";
import { backupNow, restoreFromBackup, takeRestoreMarker } from "./settings";
import { getBackupStatus, openBackupsFolder } from "./backups";
import { getUpdateStatus, installUpdate } from "./updates";
import { printToPdfAndSave } from "./pdf";
import { listPrinters, printSilently, openDrawerOverNetwork } from "./printing";
import { readDeviceSettings, writeDeviceSettings } from "./device-settings";
import { getThisDevice, registerThisDevice } from "./this-device";
import { pickImage } from "./image-picker";
import { createSync } from "./sync";
import { pinHelp } from "./pin-help";

/**
 * The desktop transport: every API channel over IPC to the shared service (@business-suite/api/service),
 * plus this computer's own calls (files, printers, cash drawer, backups, first-run setup).
 *
 * One session for the whole app: the business (null before setup), this till, and whoever logged
 * in with their PIN. The main process trusts only this session — never what the renderer says.
 */
export async function registerIpcHandlers(db: DbClient) {
  const device = await getThisDevice(db);
  const session: Session = {
    context: await getOnboardingStatus(db, device?.id),
    user: null,
    device: device && { id: device.id, code: device.code },
  };

  /** Reloads the shop's details (after changes arrived from elsewhere, or a new till joined). */
  async function reloadContext(deviceId: string) {
    session.context = await getOnboardingStatus(db, deviceId);
    // A till moved to another branch: staff of the old branch can't keep working on it.
    if (session.user?.branchId && session.user.branchId !== session.context?.branchId) session.user = null;
  }
  const sync = createSync(db, {
    onReceived: async () => {
      if (session.device) await reloadContext(session.device.id);
    },
    onJoined: async () => {
      const joined = await getThisDevice(db);
      if (!joined) return;
      session.device = { id: joined.id, code: joined.code };
      await reloadContext(joined.id);
    },
  });

  const platform: PlatformHandlers<IpcMainInvokeEvent> = {
    onboardingComplete: async (s, _event, input: CompleteOnboardingInput) => {
      // Onboarding creates the business exactly once; a replayed call must not add a second one.
      if (s.context) throw new Error("This business is already set up.");
      const { result, registered } = await withTransaction(db, async (tx) => {
        const result = await completeOnboarding(tx, input);
        return { result, registered: await registerThisDevice(tx, result.context.business.id) };
      });
      s.context = { ...result.context, deviceId: registered.id };
      s.device = { id: registered.id, code: registered.code };
      await service.audit(s, {
        action: "business.create",
        entityType: "business",
        entityId: result.context.business.id,
        summary: `Set up ${result.context.business.name}`,
        details: { businessType: input.businessType, owner: result.owner.name },
      });
      return result;
    },

    imagesPick: async () => pickImage(),
    documentSavePdf: async (_s, event, defaultFileName: string) => printToPdfAndSave(event.sender, defaultFileName),
    shellOpenExternal: async (_s, _event, url: string) => {
      if (!isWhatsAppLink(url)) {
        throw new Error("Only WhatsApp share links may be opened from the renderer.");
      }
      return shell.openExternal(url);
    },

    settingsBackupNow: async (s) => {
      if (!s.context) throw new Error("This business isn't set up yet.");
      const result = await backupNow(db);
      if (!("cancelled" in result))
        await service.audit(s, { action: "backup.manual", summary: "Saved a backup copy", details: { path: result.path } });
      return result;
    },
    settingsRestoreBackup: async (s) => {
      if (!s.context) throw new Error("This business isn't set up yet.");
      return restoreFromBackup(s.user ? { id: s.user.id, name: s.user.name } : null);
    },
    settingsBackupStatus: async () => getBackupStatus(),
    settingsOpenBackupsFolder: async () => openBackupsFolder(),
    appUpdateStatus: async () => getUpdateStatus(),
    appUpdateInstall: async () => installUpdate(),

    // This computer's printers, cash drawer and scanner (plans/research/hardware.md).
    devicesListPrinters: async (_s, event) => listPrinters(event.sender),
    devicesGetSettings: async () => readDeviceSettings(),
    devicesSaveSettings: async (s, _event, input: DeviceSettingsInput) => {
      const saved = writeDeviceSettings(input);
      await service.audit(s, {
        action: "devices.update",
        summary: "Changed this computer's printer and drawer settings",
        details: saved,
      });
      return saved;
    },
    devicesPrint: async (_s, event, options: SilentPrintOptions) =>
      printSilently(event.sender, {
        deviceName: String(options.deviceName),
        widthMm: Number(options.widthMm),
        heightMm: Number(options.heightMm),
        copies: Number(options.copies) || 1,
      }),
    /** Uses the saved settings (never an address from the screen). A manual "no sale" opening is logged. */
    devicesOpenDrawer: async (s, _event, reason: "sale" | "manual") => {
      const settings = readDeviceSettings();
      if (settings.drawer !== "network") throw new Error("No network cash drawer is set up on this computer.");
      await openDrawerOverNetwork(settings.drawerHost, settings.drawerPort);
      if (reason !== "sale") await service.audit(s, { action: "drawer.open", summary: "Cash drawer opened (no sale)" });
    },

    shopStanding: async () => sync.standing(),
    // This computer's link to the shop online (plans/research/sync-engine.md, B5).
    syncStatus: async () => sync.status(),
    syncNow: async () => sync.syncNow(),
    syncGoOnline: async (s, _event, input: GoOnlineInput) => {
      if (!s.context || !s.device || !s.user) throw new Error("This business isn't set up yet.");
      // The server logs it (and the entry comes down with the shop's other changes).
      return sync.goOnline(input, s.user, s.device.id);
    },
    syncStop: async (s) => {
      if (!s.user) throw new Error("Log in first.");
      // The server logs it while it can still be reached.
      return sync.stop(s.user);
    },
    syncJoin: async (s, _event, input: JoinShopInput) => {
      if (s.context) throw new Error("This computer already has a shop.");
      return sync.join(input);
    },
    syncLinkStart: async (s) => {
      if (s.context) throw new Error("This computer already has a shop.");
      return sync.startLink();
    },
    syncLinkCheck: async (s) => {
      if (s.context) throw new Error("This computer already has a shop.");
      return sync.checkLink();
    },
    // The QR code is approved on the owner's phone, in the web app.
    syncLinkApprove: async () => {
      throw new Error("Open the QR code's link on your phone to approve a computer.");
    },
    // A phone as this till's scanner (online shops); the phone's own page runs in the web app.
    scannerStart: async () => sync.startPhoneScanner(),
    scannerReceive: async (_s, _event, id: string) => sync.receivePhoneScans(id),
    scannerStop: async (_s, _event, id: string) => sync.stopPhoneScanner(id),
    scannerPush: async () => {
      throw new Error("Open the QR code's link on your phone to use it as a scanner.");
    },
    syncCreatePairingCode: async (s, _event, input: PairingCodeInput) => {
      if (!s.user) throw new Error("Log in first.");
      // Logged by the server, with the branch's name.
      return sync.createPairingCode(input, s.user);
    },
  };

  const service = createService(db, platform, { pinHelp, oldTillsForBatches: () => sync.oldTillsForBatches() });

  // A restore relaunches the app with the restored database, so it is recorded here, in
  // that database, from the note settings.ts left behind.
  const restored = takeRestoreMarker();
  if (restored) {
    await service.audit(
      session,
      {
        action: "backup.restore",
        summary: `Restored business data from backup ${restored.fileName}`,
        details: { file: restored.filePath, restoredAt: restored.at },
      },
      restored.actor,
    );
  }

  for (const channel of Object.keys(API_CHANNELS) as ChannelName[]) {
    ipcMain.handle(API_CHANNELS[channel], (event, ...args) => service.call(channel, session, event, args));
  }
  sync.start();
  void pinHelp.whatsApp(); // remembered now, for a day without internet
}
