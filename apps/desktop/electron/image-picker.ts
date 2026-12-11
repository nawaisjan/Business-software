import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { MAX_PICTURE_BYTES, PICTURE_TOO_LARGE } from "@business-suite/core";

const require = createRequire(import.meta.url);
const { dialog } = require("electron") as typeof import("electron");

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Returns a data URL, never the raw file — the renderer resizes/compresses it via
 * canvas (capped ~200x200 / ~50KB) before it's ever sent back to be stored.
 */
export async function pickImage(): Promise<{ dataUrl: string } | { cancelled: true }> {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Choose a picture",
    properties: ["openFile"],
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
  });

  if (canceled || filePaths.length === 0) {
    return { cancelled: true };
  }

  const filePath = filePaths[0]!;
  const mime = MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? "image/png";
  if (fs.statSync(filePath).size > MAX_PICTURE_BYTES) {
    throw new Error(PICTURE_TOO_LARGE);
  }
  const buffer = fs.readFileSync(filePath);
  return { dataUrl: `data:${mime};base64,${buffer.toString("base64")}` };
}
