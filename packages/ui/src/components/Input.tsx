import * as React from "react";
import { cn } from "../lib/cn";

export interface FieldProps {
  label?: string;
  error?: string;
  hint?: string;
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement>, FieldProps {
  /** A small button inside the box, at its end (show/hide a password). */
  trailing?: React.ReactNode;
}

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement>, FieldProps {}

let idCounter = 0;
function useStableId(providedId?: string) {
  const generated = React.useRef<string>();
  if (!generated.current) {
    idCounter += 1;
    generated.current = `field-${idCounter}`;
  }
  return providedId ?? generated.current;
}

// Phones: taller rounded boxes, 16 px text (smaller makes iPhones zoom in on focus).
const CONTROL_CLASS =
  "w-full rounded border border-neutral-300 bg-white px-3 text-body text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:rounded-xl max-md:px-4 max-md:text-[16px]";
/** A one-line control's height: 40 px, 48 px on phones. */
const CONTROL_HEIGHT = "h-10 max-md:h-12";
const CONTROL_ERROR_CLASS = "border-danger-500 focus-visible:ring-danger-500";

/**
 * Label, hint and error around any form control (Input, Textarea, Select), linked for screen readers.
 * Phones (plans/research/mobile-web.md): an outlined box with its label on the top border.
 */
export function Field({
  id,
  label,
  error,
  hint,
  required,
  children,
}: FieldProps & {
  required?: boolean;
  id?: string;
  children: (control: { id: string; describedBy?: string }) => React.ReactNode;
}) {
  const fieldId = useStableId(id);
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  return (
    <div className="relative flex flex-col gap-1.5 max-md:mt-1.5">
      {label && (
        <label
          htmlFor={fieldId}
          className="text-body font-medium text-neutral-800 max-md:pointer-events-none max-md:absolute max-md:start-3 max-md:top-0 max-md:z-[1] max-md:max-w-[calc(100%-1.5rem)] max-md:-translate-y-1/2 max-md:truncate max-md:bg-white max-md:px-1 max-md:text-caption max-md:text-neutral-600"
        >
          {label}
          {required && (
            <span className="text-danger-500 ms-1" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children({ id: fieldId, describedBy: error ? errorId : hint ? hintId : undefined })}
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
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, id, required, trailing, ...props }, ref) => (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      {(control) => {
        const input = (
          <input
            id={control.id}
            ref={ref}
            required={required}
            aria-invalid={!!error || undefined}
            aria-describedby={control.describedBy}
            className={cn(
              CONTROL_HEIGHT,
              CONTROL_CLASS,
              error && CONTROL_ERROR_CLASS,
              trailing && "pe-11 max-md:pe-12",
              className,
            )}
            {...props}
          />
        );
        if (!trailing) return input;
        return (
          <div className="relative">
            {input}
            <div className="absolute inset-y-0 end-1 flex items-center">{trailing}</div>
          </div>
        );
      }}
    </Field>
  ),
);
Input.displayName = "Input";

/** Several lines of free text (payment details, longer notes). */
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, hint, id, required, rows = 3, ...props }, ref) => (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      {(control) => (
        <textarea
          id={control.id}
          ref={ref}
          rows={rows}
          required={required}
          aria-invalid={!!error || undefined}
          aria-describedby={control.describedBy}
          className={cn("resize-y py-2 max-md:py-3", CONTROL_CLASS, error && CONTROL_ERROR_CLASS, className)}
          {...props}
        />
      )}
    </Field>
  ),
);
Textarea.displayName = "Textarea";
