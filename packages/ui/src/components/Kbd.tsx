import * as React from "react";
import { cn } from "../lib/cn";

/** A keyboard key hint, e.g. <Kbd>Ctrl</Kbd><Kbd>K</Kbd>. Not on phones: no keys to press. */
export function Kbd({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded border border-neutral-300 bg-neutral-50 px-1 font-sans text-micro font-medium text-neutral-600 max-md:hidden",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
