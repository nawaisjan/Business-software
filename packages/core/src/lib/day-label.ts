/** "30 Nov 2026": a day as messages from core name it. */
export function dayLabel(at: number): string {
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
