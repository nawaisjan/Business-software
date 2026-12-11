import * as React from "react";
import { useTranslation } from "react-i18next";
import { Delete } from "lucide-react";
import { cn } from "@business-suite/ui";

const MAX_LENGTH = 6;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export interface PinPadProps {
  value: string;
  onChange: (pin: string) => void;
  /** Read out to screen readers and shown above the dots. */
  label: string;
  error?: string | null;
  autoFocus?: boolean;
}

/**
 * PIN entry for touch and keyboard alike: six dots, a 3×4 keypad, and typing/Backspace on a
 * physical keyboard. Digits only, 4–6 long (the PIN rule in core's user schema). Place it in a
 * <form>: Enter submits that form like any input.
 */
export function PinPad({ value, onChange, label, error, autoFocus }: PinPadProps) {
  const { t } = useTranslation("auth");
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const press = (digit: string) => {
    if (value.length < MAX_LENGTH) onChange(value + digit);
    inputRef.current?.focus();
  };
  const backspace = () => {
    onChange(value.slice(0, -1));
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <label className="flex flex-col items-center gap-3" onClick={() => inputRef.current?.focus()}>
        <span className="text-body font-medium text-neutral-800">{label}</span>
        {/* The real input (visually hidden) takes typing, paste and screen readers. */}
        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={MAX_LENGTH}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, MAX_LENGTH))}
          aria-invalid={!!error || undefined}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="flex gap-3 rounded-full px-3 py-2 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500"
        >
          {Array.from({ length: MAX_LENGTH }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-3.5 w-3.5 rounded-full border-2 transition-colors",
                i < value.length ? "border-accent-600 bg-accent-600" : "border-neutral-300",
                i >= 4 && i >= value.length && "border-dashed",
              )}
            />
          ))}
        </span>
      </label>

      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((digit) => (
          <PadButton key={digit} onClick={() => press(digit)}>
            {digit}
          </PadButton>
        ))}
        <span />
        <PadButton onClick={() => press("0")}>0</PadButton>
        <PadButton onClick={backspace} aria-label={t("pinPad.backspace")} disabled={value.length === 0}>
          <Delete className="h-5 w-5" aria-hidden="true" />
        </PadButton>
      </div>

      {error && (
        <p role="alert" className="text-caption text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}

function PadButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={cn(
        "flex h-14 w-20 items-center justify-center rounded-lg bg-white text-headline font-medium tabular-nums text-neutral-900 shadow-card",
        "hover:bg-neutral-50 active:bg-neutral-100 disabled:opacity-40",
        className,
      )}
      {...props}
    />
  );
}
