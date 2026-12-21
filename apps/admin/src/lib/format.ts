import type { PaymentMethod, ShopRow, ShopStatus } from "@business-suite/api/admin";

/** Days and times as our team reads them: in Pakistan, whatever this computer's clock is set to. */
const TIME_ZONE = "Asia/Karachi";
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TIME_ZONE });
const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE });

/** "2026-02-04" → "4 Feb 2026". */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));
export const formatDate = (at: number) => dateFormat.format(at);
export const formatWhen = (at: number) => `${dateFormat.format(at)}, ${timeFormat.format(at)}`;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const days = (n: number) => plural(n, "day");
export const monthsText = (n: number) => plural(n, "month");

/** "820 KB", "45.2 MB", "1.3 GB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KB`;
  return bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** "5 minutes ago"; the date once it is more than a month. */
export function timeAgo(at: number | null, now = Date.now()): string {
  if (at == null) return "Never";
  const ago = now - at;
  if (ago < 2 * MINUTE) return "Just now";
  if (ago < HOUR) return `${plural(Math.floor(ago / MINUTE), "minute")} ago`;
  if (ago < DAY) return `${plural(Math.floor(ago / HOUR), "hour")} ago`;
  if (ago < 31 * DAY) return `${days(Math.floor(ago / DAY))} ago`;
  return formatDate(at);
}

/** The same inside a sentence: "joined just now". */
export const agoInText = (at: number) => timeAgo(at).replace("Just", "just");

/** Where a shop is in its time: "12 days left", "3 days late". */
export function timeLeft({ daysLeft, status }: Pick<ShopRow, "daysLeft" | "status">): string | null {
  if (daysLeft == null || status === "stopped") return null;
  if (daysLeft < 0) return `${days(-daysLeft)} late`;
  return daysLeft === 0 ? "Last day today" : `${days(daysLeft)} left`;
}

export const STATUS_LABEL: Record<ShopStatus, string> = { active: "Active", trial: "Trial", late: "Late", stopped: "Stopped" };
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank: "Bank",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
  other: "Other",
};
export const ROLE_LABEL = { admin: "Admin", support: "Support" } as const;
