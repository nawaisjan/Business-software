import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { Info } from "lucide-react";
import { cn } from "../lib/cn";

/**
 * A small ⓘ that shows a short note in a dark bubble: on mouse hover, on keyboard focus, or on
 * tap (touch screens have no hover). Inside another button (a POS cart line) it can't be a button
 * itself: `interactive={false}` makes it hover-only, and the screen shows the note on tap instead.
 */
export function InfoTip({
  label,
  children,
  tone = "neutral",
  interactive = true,
  className,
}: {
  /** What the ⓘ is about, read out by screen readers. */
  label: string;
  children: React.ReactNode;
  /** "danger": the ⓘ itself turns red (e.g. a price below cost), so it stands out unopened. */
  tone?: "neutral" | "danger";
  interactive?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const mouse = React.useRef(false);
  const hover = {
    onPointerEnter: (e: React.PointerEvent) => {
      mouse.current = e.pointerType === "mouse";
      if (mouse.current) setOpen(true);
    },
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && setOpen(false),
  };
  const icon = (
    <Info className={cn("h-3.5 w-3.5", tone === "danger" ? "text-danger-500" : "text-neutral-400")} aria-hidden="true" />
  );
  const spot = cn("inline-flex h-5 min-h-0 w-5 shrink-0 items-center justify-center rounded-full align-middle", className);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {interactive ? (
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={label}
            {...hover}
            // A mouse already opened it on hover; a tap toggles it.
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (!mouse.current) setOpen((o) => !o);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            className={cn(
              spot,
              "hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
            )}
          >
            {icon}
          </button>
        </Popover.Trigger>
      ) : (
        <Popover.Anchor asChild>
          <span {...hover} className={spot}>
            {icon}
          </span>
        </Popover.Anchor>
      )}
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={6}
          collisionPadding={8}
          // A note, not a dialog: the cursor stays where it was.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="z-50 max-w-xs rounded-lg bg-neutral-900 px-3 py-2 text-caption text-white shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in"
        >
          {children}
          <Popover.Arrow className="fill-neutral-900" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
