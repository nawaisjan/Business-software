import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Modal, useToast } from "@business-suite/ui";
import type { SafeUser } from "@business-suite/core";
import { ipcErrorMessage } from "../lib/errors";
import { PinPad } from "./PinPad";
import { NewPinField, useNewPin } from "./NewPinField";

/** A dialog around one PIN form: Enter or the main button moves it on. */
function PinModal({
  open,
  title,
  description,
  submitLabel,
  isSubmitting,
  onSubmit,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  submitLabel: string;
  isSubmitting: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("common");
  const formId = React.useId();
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !isSubmitting && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={formId} isLoading={isSubmitting}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex justify-center py-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </Modal>
  );
}

/** Anyone logged in: their current PIN, then a new one (typed twice). */
export function ChangePinModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation("auth");
  const toast = useToast();
  const [currentPin, setCurrentPin] = React.useState("");
  const [currentOk, setCurrentOk] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const newPin = useNewPin();

  const close = () => {
    setCurrentPin("");
    setCurrentOk(false);
    setError(null);
    newPin.restart();
    onClose();
  };
  const mutation = useMutation({
    mutationFn: (pin: string) => window.api.changePin({ currentPin, newPin: pin }),
    onSuccess: () => {
      toast.success(t("changePin.done"));
      close();
    },
    // A wrong current PIN (or the lock it leads to) sends them back to the first step.
    onError: (e) => {
      setError(ipcErrorMessage(e));
      setCurrentPin("");
      setCurrentOk(false);
      newPin.restart();
    },
  });

  function submit() {
    setError(null);
    if (!currentOk) return currentPin.length >= 4 && setCurrentOk(true);
    const pin = newPin.advance();
    if (pin) mutation.mutate(pin);
  }

  return (
    <PinModal
      open={open}
      title={t("changePin.title")}
      submitLabel={currentOk && newPin.confirming ? t("changePin.save") : t("changePin.next")}
      isSubmitting={mutation.isPending}
      onSubmit={submit}
      onClose={close}
    >
      {currentOk ? (
        <NewPinField state={newPin} autoFocus disabled={mutation.isPending} />
      ) : (
        <PinPad
          key="current"
          label={t("changePin.current")}
          value={currentPin}
          onChange={setCurrentPin}
          error={error}
          autoFocus
        />
      )}
    </PinModal>
  );
}

/** The owner sets a new PIN for a staff member who forgot theirs (it also clears their lock). */
export function ResetPinModal({ user, onClose }: { user: SafeUser | null; onClose: () => void }) {
  const { t } = useTranslation("auth");
  const toast = useToast();
  const queryClient = useQueryClient();
  const newPin = useNewPin();
  const close = () => {
    newPin.restart();
    mutation.reset();
    onClose();
  };
  const mutation = useMutation({
    mutationFn: (pin: string) => window.api.resetPin({ userId: user!.id, newPin: pin }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      toast.success(t("resetPin.done", { name: updated.name }));
      close();
    },
  });

  return (
    <PinModal
      open={!!user}
      title={t("resetPin.title", { name: user?.name ?? "" })}
      description={t("resetPin.hint")}
      submitLabel={newPin.confirming ? t("resetPin.save") : t("changePin.next")}
      isSubmitting={mutation.isPending}
      onSubmit={() => {
        const pin = newPin.advance();
        if (pin) mutation.mutate(pin);
      }}
      onClose={close}
    >
      <div className="flex flex-col items-center gap-3">
        <NewPinField state={newPin} autoFocus disabled={mutation.isPending} />
        {mutation.error && (
          <p role="alert" className="text-caption text-danger-600">
            {ipcErrorMessage(mutation.error)}
          </p>
        )}
      </div>
    </PinModal>
  );
}
