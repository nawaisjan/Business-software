import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle } from "lucide-react";
import { Button, OnColor } from "./Button";
import { useBackCloses } from "../lib/use-back-closes";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the exact thing and consequence: "Void sale A-000123 (Rs 4,500)?" */
  title: string;
  /** What will happen, in plain words. */
  description?: React.ReactNode;
  /** The verb, never "OK": "Void sale", "Delete payment", "Restore backup". */
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" for anything destructive or irreversible (red button + warning icon). */
  tone?: "danger" | "default";
  /** Runs on confirm — usually mutation.mutate(). Close the dialog in the mutation's onSuccess. */
  onConfirm: () => void;
  /** The failure to show (dialog stays open); clear it when the dialog closes. */
  error?: string | null;
  /** Usually mutation.isPending — disables both buttons and prevents closing. */
  isLoading?: boolean;
  children?: React.ReactNode;
}

/**
 * The one confirmation dialog for destructive or risky actions (plan §5.4). Focus starts
 * on Cancel, so Enter alone never confirms something irreversible.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
  error,
  isLoading,
  children,
}: ConfirmDialogProps) {
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const busy = !!isLoading;
  useBackCloses(open, () => !busy && onOpenChange(false));

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-neutral-900/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        {/* Centred with physical left-1/2 on purpose: centring is the same in LTR and RTL, while start-1/2 + -translate-x-1/2 lands off-centre in Urdu/Pashto. */}
        <Dialog.Content
          role="alertdialog"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            cancelRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-6 shadow-overlay focus:outline-none max-md:w-[calc(100%-2rem)] max-md:p-5"
        >
          <OnColor on={false}>
            {/* Long text scrolls; the error and the buttons always show. */}
            <div className="flex min-h-0 gap-4 overflow-y-auto">
              {tone === "danger" && (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-50">
                  <AlertTriangle className="h-5 w-5 text-danger-500" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-headline text-neutral-900">{title}</Dialog.Title>
                {description ? (
                  <Dialog.Description asChild>
                    <div className="mt-2 text-body text-neutral-600">{description}</div>
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
                {children && <div className="mt-3">{children}</div>}
              </div>
            </div>
            {error && (
              <p
                role="alert"
                className="mt-3 shrink-0 rounded border border-danger-200 bg-danger-50 px-3 py-2 text-caption text-danger-700"
              >
                {error}
              </p>
            )}
            <div className="mt-6 flex shrink-0 justify-end gap-2 max-md:[&>*]:flex-1">
              <Button ref={cancelRef} variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                {cancelLabel}
              </Button>
              <Button variant={tone === "danger" ? "destructive" : "primary"} onClick={onConfirm} isLoading={busy}>
                {confirmLabel}
              </Button>
            </div>
          </OnColor>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
