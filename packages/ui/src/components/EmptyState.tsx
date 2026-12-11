import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  /** Optional second, quieter action (e.g. "Import from Excel" next to "Add item"). */
  secondaryAction?: React.ReactNode;
  /** Smaller variant for use inside a card or panel. */
  compact?: boolean;
  className?: string;
}

/**
 * Every empty screen in the app uses this — icon + one sentence + one CTA.
 * Never render a bare empty table (project brief §5).
 */
export function EmptyState({ icon: Icon, title, description, action, secondaryAction, compact, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-3 text-center", compact ? "py-6" : "py-16", className)}>
      <div className={cn("flex items-center justify-center rounded-full bg-accent-50", compact ? "h-10 w-10" : "h-16 w-16")}>
        <Icon className={cn("text-accent-500", compact ? "h-5 w-5" : "h-8 w-8")} aria-hidden="true" />
      </div>
      <p className={cn("text-neutral-900", compact ? "text-body font-medium" : "text-headline")}>{title}</p>
      <p className="max-w-sm text-body text-neutral-500">{description}</p>
      {(action || secondaryAction) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
