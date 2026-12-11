import net from "node:net";
import type { WebContents } from "electron";
import { DRAWER_KICK } from "@business-suite/core";
import type { PrinterInfo, SilentPrintOptions } from "@business-suite/api";

export async function listPrinters(sender: WebContents): Promise<PrinterInfo[]> {
  const printers = await sender.getPrintersAsync();
  return printers.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: p.isDefault }));
}

/**
 * Prints what the calling window is showing (screens hide everything but the paper when
 * printing) on a chosen printer without the dialog. The page is exactly as tall as the
 * content, so a thermal printer's cutter cuts right after the receipt.
 */
export async function printSilently(sender: WebContents, options: SilentPrintOptions): Promise<void> {
  const known = (await sender.getPrintersAsync()).some((p) => p.name === options.deviceName);
  if (!known)
    throw new Error(
      `The printer "${options.deviceName}" isn't connected to this computer. Check it in Settings → This computer.`,
    );
  const microns = (mm: number) => Math.round(mm * 1000);
  await new Promise<void>((resolve, reject) => {
    sender.print(
      {
        silent: true,
        printBackground: true,
        deviceName: options.deviceName,
        copies: Math.min(Math.max(Math.round(options.copies), 1), 3),
        margins: { marginType: "none" },
        // Chromium needs at least ~10 mm; long receipts are fine on roll paper.
        pageSize: { width: microns(Math.max(options.widthMm, 20)), height: microns(Math.max(options.heightMm, 10)) },
      },
      (success, failureReason) =>
        success ? resolve() : reject(new Error(`Printing failed: ${failureReason || "unknown error"}`)),
    );
  });
}

/** Sends the ESC/POS drawer kick to a network printer (raw TCP, usually port 9100). */
export function openDrawerOverNetwork(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const fail = (message: string) => {
      socket.destroy();
      reject(new Error(message));
    };
    socket.setTimeout(3000, () =>
      fail(`The cash drawer's printer (${host}:${port}) didn't answer. Check it's on and connected.`),
    );
    socket.once("error", (e) => fail(`Couldn't reach the cash drawer's printer (${host}:${port}): ${e.message}`));
    socket.once("connect", () => socket.end(Buffer.from(DRAWER_KICK), () => resolve()));
  });
}
