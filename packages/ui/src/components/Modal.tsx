import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "../lib/cn";
import { useBackCloses } from "../lib/use-back-closes";
import { PHONE_BAND, type BandTone } from "../lib/brand-band";
import { OnColor } from "./Button";

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One line under the title saying what happens; read out with the title. */
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** Phones: the title bar's colour (red for money going out, green for money coming in). */
  tone?: BandTone;
  /** Phones: under the buttons, e.g. an amount keypad. */
  phoneBottom?: React.ReactNode;
  /** Under the title, staying put while the body scrolls (a picker's search box). */
  toolbar?: React.ReactNode;
}

const CLOSE =
  "rounded text-neutral-500 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";

/**
 * A form or detail in a dialog. Phones (plans/research/mobile-web.md): a screen of its own, a
 * brand-colour title bar with a back arrow, the buttons fixed at the bottom (above the keyboard)
 * at full width.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  tone = "accent",
  phoneBottom,
  toolbar,
}: ModalProps) {
  useBackCloses(open, () => onOpenChange(false));
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-neutral-900/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        {/* Centred with physical left-1/2 on purpose: centring is the same in LTR and RTL, while start-1/2 + -translate-x-1/2 lands off-centre in Urdu/Pashto. */}
        <Dialog.Content
          // A field marked data-autofocus gets the cursor on open (Radix would focus the Close button first).
          onOpenAutoFocus={(e) => {
            const field = (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-autofocus]");
            if (field) {
              e.preventDefault();
              field.focus();
            }
          }}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-white p-6 shadow-xl focus:outline-none",
            className,
            "max-md:inset-0 max-md:max-h-none max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:p-0 max-md:shadow-none max-md:data-[state=open]:animate-in max-md:data-[state=open]:fade-in max-md:data-[state=open]:slide-in-from-bottom-4 motion-reduce:animate-none",
          )}
        >
          <OnColor on={false}>
            <div
              className={cn(
                "mb-4 flex items-start justify-between gap-4 max-md:mb-0 max-md:items-center max-md:justify-start max-md:gap-2 max-md:px-2 max-md:pb-3 max-md:pt-[max(0.75rem,env(safe-area-inset-top))]",
                PHONE_BAND[tone],
              )}
            >
              {/* Phones: back, like any other screen. */}
              <Dialog.Close asChild>
                <button
                  aria-label="Close"
                  className={cn(
                    CLOSE,
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 md:hidden",
                  )}
                >
                  <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
                </button>
              </Dialog.Close>
              <div className="flex min-w-0 flex-col gap-1 max-md:gap-0">
                <Dialog.Title className="text-headline text-neutral-900 max-md:truncate max-md:text-[1.125rem] max-md:font-semibold max-md:text-white">
                  {title}
                </Dialog.Title>
                {description && (
                  <Dialog.Description className="text-caption text-neutral-500 max-md:text-white/80">
                    {description}
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close asChild>
                <button aria-label="Close" className={cn(CLOSE, "p-1 max-md:hidden")}>
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            {toolbar && (
              <div className="mb-3 max-md:mb-0 max-md:border-b max-md:border-neutral-200 max-md:px-4 max-md:py-3">{toolbar}</div>
            )}
            {/* A form taller than the window scrolls here; the title and buttons stay in view (the padding keeps focus rings unclipped). */}
            <div className="-m-1 min-h-0 flex-1 overflow-y-auto p-1 max-md:m-0 max-md:px-4 max-md:pb-4 max-md:pt-5">
              {children}
            </div>
            {footer && (
              <div className="mt-6 flex justify-end gap-2 max-md:mt-0 max-md:border-t max-md:border-neutral-200 max-md:px-4 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:pt-3 max-md:[&>*]:h-12 max-md:[&>*]:flex-1 max-md:[&>*]:text-body max-md:[&>*]:font-semibold">
                {footer}
              </div>
            )}
            {phoneBottom && <div className="md:hidden">{phoneBottom}</div>}
          </OnColor>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
