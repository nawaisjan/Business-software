import type * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@business-suite/ui";

const TONES = {
  info: "border-info-200 bg-info-50 text-info-900",
  warning: "border-warning-200 bg-warning-50 text-warning-900",
  danger: "border-danger-200 bg-danger-50 text-danger-800",
};

/** A line above every page (offline, an update, the shop's payment). `danger` is read out at once. */
export function AppBanner({
  tone,
  icon: Icon,
  action,
  children,
}: {
  tone: keyof typeof TONES;
  icon: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  // md:mb-6 matches the page header's md:-mt-6, which would otherwise cover the banner's lower edge.
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-2.5 text-body md:mb-6 print:hidden",
        TONES[tone],
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}
