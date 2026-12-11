import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";

export interface MetricCardProps {
  label: string;
  value: string;
  icon?: LucideIcon;
  /** "positive" = green (e.g. receivable), "negative" = red (e.g. payable). Status only — never a button color. */
  tone?: "neutral" | "positive" | "negative";
  /** A small line under the value, e.g. the change vs the previous period. */
  detail?: ReactNode;
  className?: string;
}

/** Text color per status tone — shared by MetricCard and SummaryStat. */
export const toneTextStyles: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  neutral: "text-neutral-900",
  positive: "text-success-600",
  negative: "text-danger-600",
};

const toneIconStyles: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  neutral: "bg-neutral-100 text-neutral-500",
  positive: "bg-success-50 text-success-600",
  negative: "bg-danger-50 text-danger-600",
};

/** The Home dashboard's 4 metric cards — the numbers that matter, large and above the fold (brief §5). */
export function MetricCard({ label, value, icon: Icon, tone = "neutral", detail, className }: MetricCardProps) {
  return (
    <div className={cn("rounded-xl bg-white p-5 shadow-sm ring-1 ring-neutral-900/5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-caption font-medium text-neutral-500">{label}</p>
          <p className={cn("mt-1 text-display", toneTextStyles[tone])}>{value}</p>
          {detail && <div className="mt-1 text-caption text-neutral-500">{detail}</div>}
        </div>
        {Icon && (
          <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", toneIconStyles[tone])}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
        )}
      </div>
    </div>
  );
}
