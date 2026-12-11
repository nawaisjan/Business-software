import { z } from "zod";

/** Roll label sizes (width × height, mm) or an A4 sheet of stickers. */
export const LABEL_SIZES = ["38x25", "50x25", "50x30", "a4"] as const;
export type LabelSize = (typeof LABEL_SIZES)[number];

export const DRAWER_MODES = ["none", "driver", "network"] as const;

/** Hostname or IPv4 address of a network printer. */
const HOST = /^(?=.{1,100}$)[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;

/**
 * Printers, cash drawer and scanner for THIS computer (plans/research/hardware.md). Kept in
 * a file next to the app's data, never in the shop database: each till has its own devices.
 * Every field has a default, so an old or damaged file still loads.
 */
export const deviceSettingsSchema = z
  .object({
    /** "" = ask with the print dialog. */
    receiptPrinter: z.string().max(200).default(""),
    receiptWidth: z.union([z.literal(58), z.literal(80)]).default(80),
    autoPrintReceipt: z.boolean().default(true),
    receiptCopies: z.number().int().min(1).max(3).default(1),
    drawer: z.enum(DRAWER_MODES).default("none"),
    drawerHost: z.string().trim().max(100).default(""),
    drawerPort: z.number().int().min(1).max(65535).default(9100),
    openDrawerOnCash: z.boolean().default(true),
    labelPrinter: z.string().max(200).default(""),
    labelSize: z.enum(LABEL_SIZES).default("a4"),
    /** A burst of keys closer together than this (ms) is a scanner, not a person. */
    scannerMaxGapMs: z.number().int().min(10).max(200).default(40),
    scannerMinLength: z.number().int().min(3).max(30).default(4),
  })
  .superRefine((s, ctx) => {
    if (s.drawer === "network" && !HOST.test(s.drawerHost)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["drawerHost"], message: "Enter the printer's IP address, e.g. 192.168.1.50" });
    }
  });

export type DeviceSettings = z.output<typeof deviceSettingsSchema>;
export type DeviceSettingsInput = z.input<typeof deviceSettingsSchema>;

/** The settings with nothing chosen yet. */
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = deviceSettingsSchema.parse({});

/** Width × height (mm) of one label, or null for an A4 sheet. */
export function labelSizeMm(size: LabelSize): { width: number; height: number } | null {
  if (size === "a4") return null;
  const [width, height] = size.split("x").map(Number) as [number, number];
  return { width, height };
}

/** ESC p 0 25 250: pulse drawer pin 2 for 50 ms (the standard ESC/POS drawer kick). */
export const DRAWER_KICK = [0x1b, 0x70, 0x00, 0x19, 0xfa] as const;
