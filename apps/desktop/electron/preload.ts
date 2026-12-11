import { contextBridge, ipcRenderer } from "electron";
import { createApi } from "@business-suite/api";

/**
 * The only bridge between the renderer (untrusted-ish web content) and the main process
 * (full Node/filesystem access). The renderer never gets ipcRenderer itself — only the named,
 * typed calls of the shared API contract (packages/api), sent over IPC.
 */
contextBridge.exposeInMainWorld(
  "api",
  createApi((channel, ...args) => ipcRenderer.invoke(channel, ...args)),
);
