import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";

export interface MetricCardProps {
  label: string;
  value: string;
  icon?: LucideIcon;
  /** "positive" = green (e.g. receivable), "negative" = red (e.g. payable). Status only — never a button color. */
  tone?: "neutral" | "positive" | "negative";
  className?: string;
}

const toneStyles: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  neutral: "text-neutral-900",
  positive: "text-success-600",
  negative: "text-danger-600",
};

/** The Home dashboard's 4 metric cards — the numbers that matter, large and above the fold (brief §5). */
export function MetricCard({ label, value, icon: Icon, tone = "neutral", className }: MetricCardProps) {
  return (
    <div className={cn("rounded-lg border border-neutral-200 bg-white p-5 shadow-sm", className)}>
      <div className="flex items-center justify-between">
        <span className="text-body text-neutral-500">{label}</span>
        {Icon && <Icon className="h-5 w-5 text-neutral-400" aria-hidden="true" />}
      </div>
      <p className={cn("mt-1 text-display", toneStyles[tone])}>{value}</p>
    </div>
  );
}
