import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { initDb } from "./db";
import { getOrCreateAppContext } from "./bootstrap";
import { registerIpcHandlers } from "./handlers";

// A plain `import ... from "electron"` goes through the bundler's ESM/CJS interop
// wrapper, which doesn't reliably see Electron's real API object (Electron patches
// Node's actual require() internals at the native level to return it). Going through
// createRequire's real require() sidesteps that entirely.
const require = createRequire(import.meta.url);
const { app, BrowserWindow } = require("electron") as typeof import("electron");

const dirname = path.dirname(fileURLToPath(import.meta.url));

const VITE_DEV_SERVER_URL = process.env["VITE_DEV_SERVER_URL"];

async function createWindow() {
  const db = initDb();
  const ctx = await getOrCreateAppContext(db);
  registerIpcHandlers(db, ctx);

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
  } else {
    win.loadFile(path.join(dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(createWindow);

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
