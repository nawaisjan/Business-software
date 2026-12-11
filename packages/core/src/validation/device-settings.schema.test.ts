import { describe, it, expect } from "vitest";
import { deviceSettingsSchema, DEFAULT_DEVICE_SETTINGS, labelSizeMm } from "./device-settings.schema";

describe("device settings", () => {
  it("loads defaults from nothing and keeps unknown/old files safe", async () => {
    expect(DEFAULT_DEVICE_SETTINGS).toMatchObject({ receiptPrinter: "", receiptWidth: 80, autoPrintReceipt: true, drawer: "none", labelSize: "a4", scannerMaxGapMs: 40 });
    expect(deviceSettingsSchema.parse({ receiptPrinter: "XP-80", extra: 1 })).toMatchObject({ receiptPrinter: "XP-80", receiptCopies: 1 });
  });
  it("needs a valid host for a network drawer; rejects bad widths and copies", async () => {
    expect(deviceSettingsSchema.safeParse({ drawer: "network", drawerHost: "" }).success).toBe(false);
    expect(deviceSettingsSchema.safeParse({ drawer: "network", drawerHost: "192.168.1.50" }).success).toBe(true);
    expect(deviceSettingsSchema.safeParse({ drawer: "network", drawerHost: "printer.local" }).success).toBe(true);
    expect(deviceSettingsSchema.safeParse({ drawer: "network", drawerHost: "1.2.3.4; rm -rf" }).success).toBe(false);
    expect(deviceSettingsSchema.safeParse({ receiptWidth: 70 }).success).toBe(false);
    expect(deviceSettingsSchema.safeParse({ receiptCopies: 5 }).success).toBe(false);
  });
  it("label sizes in mm", async () => {
    expect(labelSizeMm("50x25")).toEqual({ width: 50, height: 25 });
    expect(labelSizeMm("a4")).toBeNull();
  });
});
