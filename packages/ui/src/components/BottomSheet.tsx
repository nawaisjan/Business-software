import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useBackCloses } from "../lib/use-back-closes";
import { OnColor } from "./Button";

export interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
}

/**
 * A panel that slides up from the bottom of a phone (plans/research/mobile-web.md): a short list
 * of choices. Radix Dialog underneath, so focus stays inside, Escape and a tap outside close it,
 * and there is always a visible close button. Clears the iPhone home indicator.
 */
export function BottomSheet({ open, onOpenChange, title, children }: BottomSheetProps) {
  useBackCloses(open, () => onOpenChange(false));
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-neutral-900/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-white pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-overlay focus:outline-none data-[state=open]:duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom motion-reduce:animate-none"
        >
          <span className="mx-auto mt-2 h-1 w-10 rounded-full bg-neutral-300" aria-hidden="true" />
          <div className="flex items-center justify-between gap-4 px-4 pb-1 pt-2">
            <Dialog.Title className="text-body font-semibold text-neutral-900">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2">
            <OnColor on={false}>{children}</OnColor>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
