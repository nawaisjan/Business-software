import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Copy, KeyRound, Printer, ShieldAlert } from "lucide-react";
import { Button, ConfirmDialog, Modal, Skeleton } from "@business-suite/ui";
import type { SafeUser } from "@business-suite/core";
import { formatDateLabel } from "../lib/date-range";
import { ipcErrorMessage } from "../lib/errors";
import { useSessionStore } from "../lib/session-store";
import { PrintOverlay } from "./PrintOverlay";

/**
 * The owner's recovery code for a forgotten PIN, shown once (plans/research/web-app.md): copy it
 * or print it (receipt printer or the print dialog), to keep away from the till.
 */
export function RecoveryCodePanel({ code, ownerName }: { code: string; ownerName: string }) {
  const { t } = useTranslation("auth");
  const [copied, setCopied] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);

  // If the clipboard is refused, the code stays selectable on screen.
  function copy() {
    void navigator.clipboard.writeText(code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => {},
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-accent-200 bg-accent-50 p-4">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-accent-600" aria-hidden="true" />
        <p className="text-body text-neutral-700">{t("recovery.hint")}</p>
      </div>
      <p
        className="select-all rounded bg-white px-4 py-3 text-center font-mono text-headline font-semibold tracking-wider text-neutral-900"
        aria-label={t("recovery.codeLabel")}
      >
        {code}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? t("recovery.copied") : t("recovery.copy")}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setPrinting(true)}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("recovery.print")}
        </Button>
      </div>
      {printing && (
        <PrintOverlay kind="receipt" onDone={() => setPrinting(false)}>
          <div className="w-[72mm] p-2 text-center font-mono text-[12px] text-black">
            <p className="font-bold">{t("recovery.printTitle")}</p>
            <p>{t("recovery.printFor", { name: ownerName })}</p>
            <p>{formatDateLabel(Date.now())}</p>
            <p className="my-3 text-[16px] font-bold">{code}</p>
            <p>{t("recovery.printNote")}</p>
          </div>
        </PrintOverlay>
      )}
    </div>
  );
}

/**
 * Settings, the owner's own row: a recovery code, shown once. Replacing an existing code asks
 * first (the old one stops working); the first code is made straight away.
 */
export function NewRecoveryCodeDialog({ open, owner, onClose }: { open: boolean; owner: SafeUser; onClose: () => void }) {
  const { t } = useTranslation(["auth", "common"]);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => window.api.newRecoveryCode(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["users"] }),
  });
  // Once per dialog: a second code would replace the one on screen (StrictMode runs effects twice).
  const started = React.useRef(false);
  const { mutate } = mutation;
  React.useEffect(() => {
    if (!open || owner.hasRecoveryCode || started.current) return;
    started.current = true;
    mutate();
  }, [open, owner.hasRecoveryCode, mutate]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  if (mutation.data || !owner.hasRecoveryCode) {
    return (
      <Modal
        open={open}
        onOpenChange={(o) => !o && close()}
        title={t("auth:recovery.title")}
        footer={
          <Button onClick={close} disabled={!mutation.data}>
            {t("auth:recovery.saved")}
          </Button>
        }
      >
        {mutation.data ? (
          <RecoveryCodePanel code={mutation.data} ownerName={owner.name} />
        ) : mutation.error ? (
          <p role="alert" className="text-body text-danger-600">
            {ipcErrorMessage(mutation.error)}
          </p>
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </Modal>
    );
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("auth:recovery.newConfirmTitle")}
      description={t("auth:recovery.newConfirm")}
      confirmLabel={t("auth:recovery.newConfirmAction")}
      cancelLabel={t("common:cancelAction")}
      onConfirm={() => mutation.mutate()}
      isLoading={mutation.isPending}
      error={mutation.error ? ipcErrorMessage(mutation.error) : null}
    />
  );
}

/** The signed-in owner while they have no recovery code: new shops start without one, so setup stays short. */
export function useOwnerWithoutRecoveryCode(): SafeUser | null {
  const me = useSessionStore((s) => s.user);
  const users = useQuery({ queryKey: ["users"], queryFn: () => window.api.listUsers(), enabled: me?.role === "owner" });
  const owner = me?.role === "owner" ? users.data?.find((u) => u.id === me.id) : undefined;
  return owner && !owner.hasRecoveryCode ? owner : null;
}

/** Home's top card until the owner has a recovery code: the only way back in after a forgotten PIN. */
export function RecoveryCodeCard() {
  const { t } = useTranslation("auth");
  const owner = useOwnerWithoutRecoveryCode();
  // The owner as they were when opened: making the code hides this card, but its window must stay to show the code.
  const [openFor, setOpenFor] = React.useState<SafeUser | null>(null);
  return (
    <>
      {owner && (
        <div className="flex items-center gap-4 rounded-xl border border-warning-200 bg-warning-50 px-5 py-4 max-sm:flex-col max-sm:items-stretch">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-700" aria-hidden="true" />
            <div className="flex flex-col gap-0.5">
              <p className="text-body font-semibold text-warning-900">{t("recovery.title")}</p>
              <p className="text-caption text-warning-800">{t("recovery.cardHint")}</p>
            </div>
          </div>
          <Button onClick={() => setOpenFor(owner)}>
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {t("recovery.showAction")}
          </Button>
        </div>
      )}
      {openFor && <NewRecoveryCodeDialog open owner={openFor} onClose={() => setOpenFor(null)} />}
    </>
  );
}
