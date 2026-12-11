import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Input } from "@business-suite/ui";
import type { SafeUser } from "@business-suite/core";
import { ipcErrorMessage } from "../lib/errors";
import { NewPinField, useNewPin } from "../components/NewPinField";
import { RecoveryCodePanel } from "../components/RecoveryCode";

/**
 * Login screen → "Forgot PIN?" for the owner: the recovery code, then a new PIN. Works offline on
 * the shop's computer. It doesn't log in: the owner then logs in with the new PIN, after saving the
 * new recovery code (the used one stops working).
 */
export function RecoverPinForm({ owner, onBack }: { owner: SafeUser; onBack: () => void }) {
  const { t } = useTranslation(["auth", "common"]);
  const queryClient = useQueryClient();
  const [code, setCode] = React.useState("");
  const [codeEntered, setCodeEntered] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const newPin = useNewPin();

  const mutation = useMutation({
    mutationFn: (pin: string) => window.api.recoverPin({ userId: owner.id, code, newPin: pin }),
    onSuccess: (result) => {
      if (result) return void queryClient.invalidateQueries({ queryKey: ["users"] });
      backToCode(t("auth:recover.wrongCode"));
    },
    onError: (e) => backToCode(ipcErrorMessage(e)),
  });

  function backToCode(message: string) {
    setError(message);
    setCodeEntered(false);
    newPin.restart();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!codeEntered) return code.trim() ? setCodeEntered(true) : setError(t("auth:recover.codeRequired"));
    const pin = newPin.advance();
    if (pin) mutation.mutate(pin);
  }

  if (mutation.data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="text-center">
          <h2 className="text-headline font-semibold text-neutral-900">{t("auth:recover.doneTitle")}</h2>
          <p className="mt-1 text-body text-neutral-500">{t("auth:recover.doneHint")}</p>
        </div>
        <RecoveryCodePanel code={mutation.data.recoveryCode} ownerName={owner.name} />
        <Button onClick={onBack}>{t("auth:recover.logIn")}</Button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div className="text-center">
        <h2 className="text-headline font-semibold text-neutral-900">{t("auth:recover.title")}</h2>
        <p className="mt-1 text-body text-neutral-500">
          {codeEntered ? t("auth:recover.pinHint") : t("auth:recover.hint", { name: owner.name })}
        </p>
      </div>
      {codeEntered ? (
        <NewPinField state={newPin} autoFocus disabled={mutation.isPending} />
      ) : (
        <Input
          label={t("auth:recovery.codeLabel")}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="font-mono uppercase tracking-wider"
          placeholder="XXXX-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={error ?? undefined}
        />
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onBack} disabled={mutation.isPending}>
          {t("common:back")}
        </Button>
        <Button type="submit" className="flex-1" isLoading={mutation.isPending}>
          {codeEntered && newPin.confirming ? t("auth:recover.setPin") : t("auth:changePin.next")}
        </Button>
      </div>
    </form>
  );
}
