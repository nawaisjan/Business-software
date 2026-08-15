import fs from "node:fs/promises";
import { createRequire } from "node:module";
import type { WebContents } from "electron";

const require = createRequire(import.meta.url);
const { dialog } = require("electron") as typeof import("electron");

/**
 * Captures whatever the calling window is currently rendering — the renderer always
 * calls this while an InvoiceScreen (full-page replacement, print:hidden chrome) is
 * up, so printToPDF's respect for @media print CSS hides the action buttons the same
 * way window.print() does. Returns null if the user cancels the save dialog.
 */
export async function printToPdfAndSave(webContents: WebContents, defaultFileName: string): Promise<string | null> {
  const pdfBuffer = await webContents.printToPDF({ printBackground: true, pageSize: "A4" });

  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Save Invoice PDF",
    defaultPath: defaultFileName,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });

  if (canceled || !filePath) {
    return null;
  }

  await fs.writeFile(filePath, pdfBuffer);
  return filePath;
}
