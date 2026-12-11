import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Skeleton } from "./Skeleton";
import { toneTextStyles, type MetricCardProps } from "./MetricCard";

export interface SummaryStatProps {
  label: string;
  value: string | number;
  tone?: MetricCardProps["tone"];
}

/** One label + number in a summary strip (Items totals, Sale report totals). */
export function SummaryStat({ label, value, tone = "neutral" }: SummaryStatProps) {
  return (
    <div>
      <p className="text-caption text-neutral-500">{label}</p>
      <p className={cn("mt-1 text-headline font-semibold tabular-nums", toneTextStyles[tone])}>{value}</p>
    </div>
  );
}

/** The strip layout SummaryStats sit in. */
export function SummaryStats({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("flex flex-wrap gap-x-10 gap-y-3", className)}>{children}</div>;
}

/** Placeholder for a strip of `count` SummaryStats. */
export function SummaryStatsSkeleton({ count, className }: { count: number; className?: string }) {
  return (
    <SummaryStats className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-2 h-6 w-20" />
        </div>
      ))}
    </SummaryStats>
  );
}
