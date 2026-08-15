import * as React from "react";
import { cn } from "../lib/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

let idCounter = 0;
function useStableId(providedId?: string) {
  const generated = React.useRef<string>();
  if (!generated.current) {
    idCounter += 1;
    generated.current = `field-${idCounter}`;
  }
  return providedId ?? generated.current;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, id, required, ...props }, ref) => {
    const fieldId = useStableId(id);
    const errorId = `${fieldId}-error`;
    const hintId = `${fieldId}-hint`;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={fieldId} className="text-body font-medium text-neutral-800">
            {label}
            {required && (
              <span className="text-danger-500 ms-1" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}
        <input
          id={fieldId}
          ref={ref}
          required={required}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            "h-10 w-full rounded border border-neutral-300 bg-white px-3 text-body text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
            error && "border-danger-500 focus-visible:ring-danger-500",
            className,
          )}
          {...props}
        />
        {error ? (
          <p id={errorId} role="alert" aria-live="polite" className="text-caption text-danger-600">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-caption text-neutral-500">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = "Input";
