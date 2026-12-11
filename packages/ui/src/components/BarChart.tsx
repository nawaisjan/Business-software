import * as React from "react";
import { cn } from "../lib/cn";

export interface BarDatum {
  key: string;
  /** Axis/tooltip label, e.g. "Mon 3" or "14:00". */
  label: string;
  value: number;
}

export interface BarChartProps {
  data: BarDatum[];
  formatValue: (value: number) => string;
  /** Names the chart for screen readers (the visible title sits outside). */
  label: string;
  /** Show every nth axis label so they never collide (default: fits ~8). */
  labelEvery?: number;
  height?: number;
  className?: string;
}

/**
 * One-series column chart (dataviz spec): columns ≤ 24px with a 4px rounded top on a single
 * baseline, a recessive top gridline with the max value, hover tooltip per column, and a
 * visually hidden table as the text alternative. Values below 0 (a loss) hang below a zero line in red.
 */
export function BarChart({ data, formatValue, label, labelEvery, height = 160, className }: BarChartProps) {
  const [active, setActive] = React.useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const range = max - min;
  // Share of the height above and below the zero line (a loss draws down from it).
  const share = (v: number) => (range > 0 ? `${(v / range) * 100}%` : "0%");
  const barHeight = (v: number, side: number) => (v === 0 ? 0 : `${Math.max(2, (Math.abs(v) / side) * 100)}%`);
  const every = labelEvery ?? Math.max(1, Math.ceil(data.length / 8));
  const hovered = active != null ? data[active] : undefined;

  return (
    <figure className={cn("relative flex flex-col gap-1", className)}>
      <div className="flex items-center justify-between text-caption text-neutral-500" aria-hidden="true">
        <span className="tabular-nums">{max > 0 ? formatValue(max) : ""}</span>
        {hovered && (
          <span className="rounded bg-neutral-900 px-2 py-0.5 text-white tabular-nums">
            {hovered.label}: {formatValue(hovered.value)}
          </span>
        )}
      </div>
      <div
        className="flex border-t border-dashed border-neutral-200"
        style={{ height }}
        onMouseLeave={() => setActive(null)}
        aria-hidden="true"
      >
        {data.map((d, i) => (
          <div key={d.key} className="flex h-full min-w-0 flex-1 flex-col" onMouseEnter={() => setActive(i)}>
            <div
              className="flex items-end justify-center border-b border-dashed border-neutral-300 px-px"
              style={{ height: range > 0 ? share(max) : "100%" }}
            >
              {d.value > 0 && (
                <div
                  className={cn("w-full max-w-6 rounded-t bg-accent-500 transition-colors", active === i && "bg-accent-700")}
                  style={{ height: barHeight(d.value, max) }}
                />
              )}
            </div>
            {min < 0 && (
              <div className="flex items-start justify-center px-px" style={{ height: share(-min) }}>
                {d.value < 0 && (
                  <div
                    className={cn("w-full max-w-6 rounded-b bg-danger-400 transition-colors", active === i && "bg-danger-600")}
                    style={{ height: barHeight(d.value, -min) }}
                  />
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {min < 0 && (
        <span className="text-caption text-neutral-500 tabular-nums" aria-hidden="true">
          {formatValue(min)}
        </span>
      )}
      <div className="flex text-caption text-neutral-500" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
            {i % every === 0 ? d.label : ""}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{formatValue(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
