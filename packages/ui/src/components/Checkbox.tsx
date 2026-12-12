import * as React from "react";
import { cn } from "../lib/cn";

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: React.ReactNode;
  /** A line under the label saying what it does. */
  hint?: string;
}

/** A labelled checkbox; the whole label is the click target. */
export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(({ label, hint, className, ...props }, ref) => (
  <label className={cn("flex items-start gap-2 text-body text-neutral-700", className)}>
    <input ref={ref} type="checkbox" className="mt-0.5 h-4 min-h-0 w-4 shrink-0 accent-accent-600" {...props} />
    <span className="flex flex-col">
      {label}
      {hint && <span className="text-caption text-neutral-500">{hint}</span>}
    </span>
  </label>
));
Checkbox.displayName = "Checkbox";
