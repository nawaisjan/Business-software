import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, type InputProps } from "./Input";

export interface PasswordInputProps extends Omit<InputProps, "type" | "trailing"> {
  /** Names of the eye button. */
  showLabel: string;
  hideLabel: string;
}

/** A password box with an eye to show what was typed: one box instead of "type it again". */
export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(({ showLabel, hideLabel, ...props }, ref) => {
  const [shown, setShown] = React.useState(false);
  const label = shown ? hideLabel : showLabel;
  const Icon = shown ? EyeOff : Eye;
  return (
    <Input
      ref={ref}
      {...props}
      type={shown ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={label}
          aria-pressed={shown}
          title={label}
          className="flex h-9 w-9 items-center justify-center rounded-md text-neutral-500 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </button>
      }
    />
  );
});
PasswordInput.displayName = "PasswordInput";
