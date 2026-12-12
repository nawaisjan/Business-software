import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { initDb } from "./db";
import { registerIpcHandlers } from "./handlers";
import { startAutomaticBackups } from "./backups";

// A plain `import ... from "electron"` goes through the bundler's ESM/CJS interop
// wrapper, which doesn't reliably see Electron's real API object (Electron patches
// Node's actual require() internals at the native level to return it). Going through
// createRequire's real require() sidesteps that entirely.
const require = createRequire(import.meta.url);
const { app, BrowserWindow } = require("electron") as typeof import("electron");
const { autoUpdater } = require("electron-updater") as typeof import("electron-updater");

// The installed app keeps its data in "Business Suite" (package.json productName). A development
// run keeps its own folder, so it never opens or changes an installed copy's shop on the same
// computer. An explicit --user-data-dir (tests, driven runs) always wins.
if (!app.isPackaged && !app.commandLine.hasSwitch("user-data-dir")) {
  app.setPath("userData", path.join(app.getPath("appData"), "@business-suite", "desktop"));
}

const dirname = path.dirname(fileURLToPath(import.meta.url));

const VITE_DEV_SERVER_URL = process.env["VITE_DEV_SERVER_URL"];

/**
 * Database, IPC handlers and the backup scheduler are set up once per app run. On macOS
 * the window can be closed and re-opened from the Dock ("activate"); only the window is
 * re-created then — registering IPC handlers twice would throw.
 */
let appReady: Promise<void> | null = null;
function initAppOnce(): Promise<void> {
  appReady ??= (async () => {
    const db = await initDb();
    await registerIpcHandlers(db);
    startAutomaticBackups(() => db.$client);
  })();
  return appReady;
}

async function createWindow() {
  await initAppOnce();

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    webPreferences: {
      preload: path.join(dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL);
    win.webContents.openDevTools();
    win.webContents.on("console-message", (_event, _level, message, line, sourceId) => {
      console.log(`[renderer] ${message} (${sourceId}:${line})`);
    });
  } else {
    win.loadFile(path.join(dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(createWindow);

// No publish provider is configured yet (build.publish is null) — this is wired up
// ready for when one is, and stays a harmless no-op/log until then. Never run in
// dev: there's no packaged app.asar to update, and electron-updater errors loudly
// without one.
app.whenReady().then(() => {
  if (!app.isPackaged) return;
  autoUpdater.checkForUpdatesAndNotify().catch((err) => {
    console.error("Update check failed:", err);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
