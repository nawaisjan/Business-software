import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../lib/cn";
import { Field } from "./Input";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label?: string;
  error?: string;
  /** A line under the field saying what it does. */
  hint?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  required?: boolean;
  /** Name for screen readers when there's no visible label (defaults to the label). */
  "aria-label"?: string;
}

/**
 * Never pre-select "NONE" as a visible option — an empty Select shows the placeholder
 * and nothing else. Vyapar's transaction forms default the Unit column to a literal
 * "NONE" entry; that's the exact pattern the project brief calls out to avoid (§10).
 */
export function Select({
  label,
  error,
  hint,
  placeholder = "Select...",
  value,
  defaultValue,
  onValueChange,
  options,
  disabled,
  required,
  "aria-label": ariaLabel,
}: SelectProps) {
  return (
    <Field label={label} error={error} hint={hint} required={required}>
      {({ id, describedBy }) => (
        <RadixSelect.Root value={value} defaultValue={defaultValue} onValueChange={onValueChange} disabled={disabled}>
          <RadixSelect.Trigger
            id={id}
            aria-describedby={describedBy}
            aria-label={ariaLabel ?? label}
            aria-invalid={!!error || undefined}
            className={cn(
              "flex h-10 w-full items-center justify-between rounded border border-neutral-300 bg-white px-3 text-body text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 data-[placeholder]:text-neutral-400 max-md:h-12 max-md:rounded-xl max-md:px-4 max-md:text-[16px]",
              error && "border-danger-500 focus-visible:ring-danger-500",
            )}
          >
            <RadixSelect.Value placeholder={placeholder} />
            <RadixSelect.Icon>
              <ChevronDown className="h-4 w-4 text-neutral-500" aria-hidden="true" />
            </RadixSelect.Icon>
          </RadixSelect.Trigger>
          <RadixSelect.Portal>
            <RadixSelect.Content className="z-50 overflow-hidden rounded border border-neutral-200 bg-white shadow-lg">
              <RadixSelect.Viewport className="p-1">
                {options.map((option) => (
                  <RadixSelect.Item
                    key={option.value}
                    value={option.value}
                    className="relative flex h-10 cursor-pointer select-none items-center rounded px-3 pe-8 text-body text-neutral-900 outline-none data-[highlighted]:bg-accent-50"
                  >
                    <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                    <RadixSelect.ItemIndicator className="absolute end-2 inline-flex items-center">
                      <Check className="h-4 w-4 text-accent-600" aria-hidden="true" />
                    </RadixSelect.ItemIndicator>
                  </RadixSelect.Item>
                ))}
              </RadixSelect.Viewport>
            </RadixSelect.Content>
          </RadixSelect.Portal>
        </RadixSelect.Root>
      )}
    </Field>
  );
}
