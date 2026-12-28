import { z } from "zod";

/** Notification types (plans/research/notifications.md); "backup" exists only on the desktop. */
export const ALERT_KINDS = ["low_stock", "overdue", "cheques", "transfers", "deleted_bills", "fbr", "expiry", "backup"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const alertSettingsSchema = z.object({ off: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length) });
export type AlertSettingsInput = z.infer<typeof alertSettingsSchema>;

/** The types the owner switched off, from `businesses.alerts_off` (comma-separated). */
export function parseAlertsOff(stored: string): AlertKind[] {
  return ALERT_KINDS.filter((k) => stored.split(",").includes(k));
}
