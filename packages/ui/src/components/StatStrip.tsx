import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "../lib/cn";
import { Card } from "./Card";
import { toneTextStyles, type MetricCardProps } from "./MetricCard";

/**
 * Related figures side by side in one card, split by hairlines (plans/research/home-dashboard.md,
 * "Visual redesign"): calmer than a box per number. Each cell draws its own end and bottom line;
 * the grid reaches 1px past the clip, so the outer edges stay clean and a part-filled last row
 * leaves no grey gap. Cells wrap on narrow screens.
 */
export function StatStrip({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden">
      <div className={cn("-mb-px -me-px grid [&>*]:border-b [&>*]:border-e [&>*]:border-neutral-200", className)}>{children}</div>
    </div>
  );
}

/** A StatStrip on its own card: a page's or report's figures (Cash & Bank, reports). */
export function StatCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden p-0">
      <StatStrip className={className}>{children}</StatStrip>
    </Card>
  );
}

/** For a cell that is a link or button: the whole cell lights up; the keyboard ring sits inside the card. */
export const STAT_CELL =
  "flex flex-col text-start transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500";

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  /** A line under the value: the change, or what the number means. */
  detail?: ReactNode;
  /** "lg" for the one number that matters most on the page. */
  size?: "lg" | "md";
  /**
   * Phones: a tile (label over amount) for a strip of two columns, instead of one row per figure.
   * A long amount wraps onto a second line rather than being cut off.
   */
  tile?: boolean;
  tone?: MetricCardProps["tone"];
  className?: string;
}

/**
 * One figure in a StatStrip. Built from spans so it can sit inside a link or a button
 * (the cell itself is what gets clicked).
 */
export function Stat({ label, value, detail, size = "md", tone = "neutral", tile, className }: StatProps) {
  return (
    <span
      className={cn(
        tile
          ? "flex min-w-0 flex-col gap-1 px-4 py-3 text-start"
          : // Phones: one row per figure, label left and amount right, so money is never cut off.
            "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 text-start",
        "sm:flex sm:flex-col sm:items-stretch sm:gap-1 sm:p-5",
        className,
      )}
    >
      <span className="text-caption font-medium text-neutral-500">{label}</span>
      <span
        dir="ltr"
        className={cn(
          "font-semibold tabular-nums sm:truncate sm:rtl:text-end",
          tile ? "break-words rtl:text-end" : "truncate max-sm:text-end",
          detail && !tile && "max-sm:row-span-2",
          size === "lg" && !tile ? "text-headline sm:text-display" : "text-body sm:text-headline",
          size === "lg" && tile && "sm:text-display",
          toneTextStyles[tone],
        )}
      >
        {value}
      </span>
      {detail && <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-neutral-500">{detail}</span>}
    </span>
  );
}

/**
 * A change as a small tinted pill: "↑ 12%" green when it's good news, red when it's bad, grey
 * when nothing moved. The arrow's meaning is spoken, so colour is never the only signal.
 */
export function DeltaBadge({
  change,
  goodWhenUp = true,
  upLabel,
  downLabel,
}: {
  /** Percent change; 0 is shown as "0%" in grey. */
  change: number;
  goodWhenUp?: boolean;
  upLabel: string;
  downLabel: string;
}) {
  const up = change > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  const tone =
    change === 0
      ? "bg-neutral-100 text-neutral-600"
      : up === goodWhenUp
        ? "bg-success-50 text-success-700"
        : "bg-danger-50 text-danger-700";
  return (
    <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-caption font-medium", tone)}>
      {change !== 0 && <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {change !== 0 && <span className="sr-only">{up ? upLabel : downLabel}</span>}
      <span dir="ltr" className="tabular-nums">
        {Math.abs(change)}%
      </span>
    </span>
  );
}
