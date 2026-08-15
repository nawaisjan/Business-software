import { createRequire } from "node:module";
import { IPC_CHANNELS } from "./ipc-contract";

const require = createRequire(import.meta.url);
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

/**
 * The only bridge between the renderer (untrusted-ish web content) and the main
 * process (full Node/filesystem access). The renderer never gets ipcRenderer
 * directly — only these named, single-purpose methods.
 */
const api = {
  getDashboardSummary: () => ipcRenderer.invoke(IPC_CHANNELS.dashboardSummary),
  listParties: (search?: string) => ipcRenderer.invoke(IPC_CHANNELS.partiesList, search),
  createParty: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.partiesCreate, input),
  listItems: (search?: string) => ipcRenderer.invoke(IPC_CHANNELS.itemsList, search),
  createItem: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.itemsCreate, input),
  createSale: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.salesCreate, input),
};

export type BusinessSuiteApi = typeof api;

contextBridge.exposeInMainWorld("api", api);
