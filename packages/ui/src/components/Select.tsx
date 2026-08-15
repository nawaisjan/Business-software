import * as React from "react";
import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../lib/cn";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label?: string;
  error?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  required?: boolean;
}

/**
 * Never pre-select "NONE" as a visible option — an empty Select shows the placeholder
 * and nothing else. Vyapar's transaction forms default the Unit column to a literal
 * "NONE" entry; that's the exact pattern the project brief calls out to avoid (§10).
 */
export function Select({
  label,
  error,
  placeholder = "Select...",
  value,
  defaultValue,
  onValueChange,
  options,
  disabled,
  required,
}: SelectProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <span className="text-body font-medium text-neutral-800">
          {label}
          {required && (
            <span className="text-danger-500 ms-1" aria-hidden="true">
              *
            </span>
          )}
        </span>
      )}
      <RadixSelect.Root value={value} defaultValue={defaultValue} onValueChange={onValueChange} disabled={disabled}>
        <RadixSelect.Trigger
          aria-invalid={!!error || undefined}
          className={cn(
            "flex h-10 w-full items-center justify-between rounded border border-neutral-300 bg-white px-3 text-body text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 data-[placeholder]:text-neutral-400",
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
      {error && (
        <p role="alert" aria-live="polite" className="text-caption text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}
