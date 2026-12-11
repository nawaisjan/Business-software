import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  deviceSettingsSchema,
  DEFAULT_DEVICE_SETTINGS,
  type DeviceSettings,
  type DeviceSettingsInput,
} from "@business-suite/core";

const require = createRequire(import.meta.url);
const { app } = require("electron") as typeof import("electron");

/** This computer's printers/drawer/scanner settings — a file, never the (synced) shop database. */
const settingsPath = () => path.join(app.getPath("userData"), "device-settings.json");

export function readDeviceSettings(): DeviceSettings {
  try {
    const parsed = deviceSettingsSchema.safeParse(JSON.parse(fs.readFileSync(settingsPath(), "utf8")));
    return parsed.success ? parsed.data : DEFAULT_DEVICE_SETTINGS;
  } catch {
    // No file yet (first run) or unreadable: start from the defaults.
    return DEFAULT_DEVICE_SETTINGS;
  }
}

export function writeDeviceSettings(input: DeviceSettingsInput): DeviceSettings {
  const settings = deviceSettingsSchema.parse(input);
  const file = settingsPath();
  // Write then rename, so a crash mid-write never leaves a half-written file.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return settings;
}
