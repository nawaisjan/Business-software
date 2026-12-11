import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "../lib/cn";
import { useBackCloses } from "../lib/use-back-closes";
import { PHONE_BAND } from "../lib/brand-band";
import { OnColor } from "./Button";

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** The scrolling body (default padded); for content that lays itself out edge to edge. */
  bodyClassName?: string;
}

/**
 * Slides in from the end edge (right in LTR, left in RTL) rather than the centered
 * Modal — used for record-level detail/edit views (a ledger entry, an invoice) where
 * the surrounding list stays visible for context. tailwindcss-animate only ships
 * physical left/right slide utilities (no logical "end" variant), so the direction
 * is picked at render time from the document's own `dir` attribute.
 */
export function Drawer({ open, onOpenChange, title, children, footer, className, bodyClassName }: DrawerProps) {
  useBackCloses(open, () => onOpenChange(false));
  const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-neutral-900/40 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
        <Dialog.Content
          className={cn(
            "fixed inset-y-0 end-0 z-50 flex w-full max-w-md flex-col bg-white shadow-xl focus:outline-none",
            "data-[state=open]:animate-in data-[state=open]:duration-300",
            "data-[state=closed]:animate-out data-[state=closed]:duration-200",
            isRtl
              ? "data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left"
              : "data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
            className,
          )}
        >
          <OnColor on={false}>
            {/* Phones: a screen of its own with the brand title bar and a back arrow, like Modal. */}
            <div
              className={cn(
                "flex items-center justify-between border-b border-neutral-200 px-5 py-4 max-md:justify-start max-md:gap-2 max-md:border-0 max-md:px-2 max-md:pb-3 max-md:pt-[max(0.75rem,env(safe-area-inset-top))]",
                PHONE_BAND.accent,
              )}
            >
              <Dialog.Close asChild>
                <button
                  aria-label="Close"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 md:hidden"
                >
                  <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
                </button>
              </Dialog.Close>
              <Dialog.Title className="text-headline text-neutral-900 max-md:truncate max-md:text-[1.125rem] max-md:font-semibold max-md:text-white">
                {title}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  aria-label="Close"
                  className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:hidden"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            <div className={cn("flex-1 overflow-y-auto p-5", bodyClassName)}>{children}</div>
            {footer && (
              <div className="flex justify-end gap-2 border-t border-neutral-200 p-4 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            )}
          </OnColor>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
