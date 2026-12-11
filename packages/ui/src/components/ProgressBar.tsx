import { cn } from "../lib/cn";

/** A thin bar for work under way (an upload, a download): `value` of `max`. */
export function ProgressBar({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const percent = Math.min(100, Math.floor((value / Math.max(max, 1)) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn("h-2 overflow-hidden rounded-full bg-neutral-100", className)}
    >
      <div className="h-full rounded-full bg-accent-600 transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}
