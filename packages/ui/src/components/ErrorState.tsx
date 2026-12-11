import { AlertTriangle, RotateCw } from "lucide-react";
import { cn } from "../lib/cn";
import { Button } from "./Button";

export interface ErrorStateProps {
  /** Plain-language headline, e.g. "Couldn't load items". */
  title: string;
  /** What the user can do about it, e.g. "Check that the app is running and try again." */
  description: string;
  /** Usually the query's refetch. Omit when retrying can't help. */
  onRetry?: () => void;
  retryLabel?: string;
  isRetrying?: boolean;
  /** Technical message, shown collapsed for support. */
  details?: string;
  detailsLabel?: string;
  /** Smaller variant for use inside a card or panel. */
  compact?: boolean;
  className?: string;
}

/** Every failed load shows this instead of a blank screen or a misleading "Rs 0" (plan §5.2). */
export function ErrorState({
  title,
  description,
  onRetry,
  retryLabel = "Try again",
  isRetrying,
  details,
  detailsLabel = "Technical details",
  compact,
  className,
}: ErrorStateProps) {
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 text-center", compact ? "py-6" : "py-16", className)}>
      <div className={cn("flex items-center justify-center rounded-full bg-danger-50", compact ? "h-10 w-10" : "h-16 w-16")}>
        <AlertTriangle className={cn("text-danger-500", compact ? "h-5 w-5" : "h-8 w-8")} aria-hidden="true" />
      </div>
      <p className={cn("text-neutral-900", compact ? "text-body font-medium" : "text-headline")}>{title}</p>
      <p className="max-w-sm text-body text-neutral-500">{description}</p>
      {onRetry && (
        <Button variant="outline" size={compact ? "sm" : "default"} onClick={onRetry} isLoading={isRetrying} className="mt-1">
          {!isRetrying && <RotateCw className="h-4 w-4" aria-hidden="true" />}
          {retryLabel}
        </Button>
      )}
      {details && (
        <details className="mt-1 max-w-md text-start">
          <summary className="cursor-pointer text-caption text-neutral-500 hover:text-neutral-700">{detailsLabel}</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded bg-neutral-100 p-3 text-caption text-neutral-700">
            {details}
          </pre>
        </details>
      )}
    </div>
  );
}
