import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Every empty screen in the app uses this — icon + one sentence + one CTA.
 * Never render a bare empty table (project brief §5).
 */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-3 py-16 text-center", className)}>
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-50">
        <Icon className="h-8 w-8 text-accent-500" aria-hidden="true" />
      </div>
      <p className="text-headline text-neutral-900">{title}</p>
      <p className="max-w-sm text-body text-neutral-500">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
