import * as React from "react";
import { cn } from "../lib/cn";
import { useDelayedVisible } from "../hooks/use-delayed-visible";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

/** A grey placeholder block shaped like the content it stands in for. Size it with classes. */
export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div aria-hidden="true" className={cn("relative overflow-hidden rounded bg-neutral-200/70", className)} {...props}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/60 to-transparent motion-reduce:hidden" />
    </div>
  );
}

export interface LoadingProps {
  /** Accessible text announced while loading, e.g. "Loading items". */
  label: string;
  /** Wait before showing anything, so fast loads don't flicker. Default 200 ms. */
  delayMs?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wraps a skeleton layout: renders nothing for the first `delayMs`, then the skeleton,
 * with a polite status for screen readers. Use while a query has no data yet.
 */
export function Loading({ label, delayMs = 200, className, children }: LoadingProps) {
  const visible = useDelayedVisible(true, delayMs);
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {visible ? children : null}
    </div>
  );
}

export interface SkeletonRowsProps {
  rows?: number;
  columns?: number;
  className?: string;
}

/** Table-shaped skeleton matching DataTable's card, header and row rhythm. */
export function SkeletonRows({ rows = 6, columns = 4, className }: SkeletonRowsProps) {
  return (
    <div className={cn("overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5", className)}>
      <div className="flex gap-4 px-4 py-3">
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} className={cn("h-3", c === 0 ? "w-1/4" : "flex-1")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4 border-t border-neutral-100 px-4 py-4">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className={cn("h-4", c === 0 ? "w-1/4" : "flex-1", c === columns - 1 && "max-w-24")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Metric-card-shaped skeleton (label + big number). */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn("rounded-xl bg-white p-5 shadow-sm ring-1 ring-neutral-900/5", className)}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-32" />
    </div>
  );
}

/** List-shaped skeleton: rows of name + caption with a value at the end (parties, staff, warehouses). */
export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("divide-y divide-neutral-100", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}
