import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { cn } from "../lib/cn";
import { Input, type InputProps } from "./Input";

export interface Suggestion {
  /** What picking it puts in the box. */
  value: string;
  label: string;
  /** A second, quieter line (an HS code's description). */
  detail?: string;
}

export interface SuggestInputProps extends Omit<InputProps, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  /** Matches for what's typed (the caller filters); shown under the box while typing. */
  suggestions: Suggestion[];
}

/**
 * A text box that suggests entries from a list while typing (FBR's HS codes, units, sale types);
 * typing anything else is still allowed. Arrow keys move, Enter picks, Escape closes.
 */
export const SuggestInput = React.forwardRef<HTMLInputElement, SuggestInputProps>(
  ({ value, onValueChange, suggestions, onKeyDown, onBlur, ...props }, ref) => {
    const [open, setOpen] = React.useState(false);
    const [active, setActive] = React.useState(0);
    const listId = React.useId();
    const shown = open && suggestions.length > 0;

    const pick = (s: Suggestion) => {
      onValueChange(s.value);
      setOpen(false);
    };

    return (
      <Popover.Root open={shown} onOpenChange={setOpen}>
        <Popover.Anchor asChild>
          <div>
            <Input
              ref={ref}
              {...props}
              value={value}
              role="combobox"
              aria-expanded={shown}
              aria-controls={shown ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={shown ? `${listId}-${active}` : undefined}
              autoComplete="off"
              onChange={(e) => {
                onValueChange(e.target.value);
                setActive(0);
                setOpen(true);
              }}
              onKeyDown={(e) => {
                if (shown && e.key === "ArrowDown") setActive((a) => Math.min(a + 1, suggestions.length - 1));
                else if (shown && e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
                else if (shown && e.key === "Enter") pick(suggestions[active]!);
                else if (shown && e.key === "Escape") setOpen(false);
                else return onKeyDown?.(e);
                // Handled here: no form submit, no dialog closing.
                e.preventDefault();
                e.stopPropagation();
              }}
              onBlur={(e) => {
                setOpen(false);
                onBlur?.(e);
              }}
            />
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            // Only a list, not a dialog (Radix's default role).
            role="presentation"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            // The cursor stays in the box while the list is open.
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            // Inside a dialog the page is click-blocked and this list sits outside it (the dialog uses an older
            // Radix layer that doesn't see this one). Clicks here still count as inside the dialog (same React tree).
            className="pointer-events-auto z-50 max-h-72 w-[var(--radix-popover-trigger-width)] min-w-64 overflow-y-auto rounded-lg border border-neutral-200 bg-white py-1 shadow-lg"
          >
            <ul id={listId} role="listbox">
              {suggestions.map((s, i) => (
                <li
                  key={`${s.value}-${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // Keeps the cursor in the box (losing focus closes the list). Picking waits for the click, so
                  // the mouse-up doesn't land on whatever sat under the list (a dialog's Save button).
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(s)}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex cursor-pointer flex-col px-3 py-2", i === active && "bg-accent-50")}
                >
                  <span className="text-body text-neutral-900">{s.label}</span>
                  {s.detail && <span className="line-clamp-2 text-caption text-neutral-500">{s.detail}</span>}
                </li>
              ))}
            </ul>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  },
);
SuggestInput.displayName = "SuggestInput";
