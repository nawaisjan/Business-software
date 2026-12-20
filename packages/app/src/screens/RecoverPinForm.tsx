import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { Button, ErrorState, Input, QrCode, Skeleton, useCopy } from "@business-suite/ui";
import { whatsAppUrl } from "@business-suite/core/client";
import type { SafeUser } from "@business-suite/core";
import { ipcErrorMessage } from "../lib/errors";
import { useHost } from "../lib/host";
import { NewPinField, useNewPin } from "../components/NewPinField";
import { PasswordInput } from "../components/PasswordInput";
import { RecoveryCodePanel } from "../components/RecoveryCode";

/** How the owner shows it's them: their recovery code, our team's code (a computer), or the online password (the web). */
type Proof = "recoveryCode" | "help" | "password";

/**
 * Login screen → "Forgot PIN?" for the owner: the recovery code (or, without one, our team's code or
 * the online password), then a new PIN. On the shop's computer it all works offline. It doesn't log
 * in: the owner then logs in with the new PIN, after saving the new recovery code (the used one
 * stops working).
 */
export function RecoverPinForm({ owner, onBack }: { owner: SafeUser; onBack: () => void }) {
  const { t } = useTranslation(["auth", "common"]);
  const { account } = useHost();
  const queryClient = useQueryClient();
  const withoutCode: Proof = account ? "password" : "help";
  const [proof, setProof] = React.useState<Proof>(owner.hasRecoveryCode ? "recoveryCode" : withoutCode);
  const [typed, setTyped] = React.useState("");
  const [proved, setProved] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const newPin = useNewPin();

  const mutation = useMutation({
    mutationFn: (pin: string) =>
      proof === "password"
        ? account!.replacePin({ userId: owner.id, password: typed, newPin: pin })
        : window.api[proof === "help" ? "recoverPinWithHelp" : "recoverPin"]({ userId: owner.id, code: typed, newPin: pin }),
    onSuccess: (result) => {
      if (result) return void queryClient.invalidateQueries({ queryKey: ["users"] });
      backToProof(t("auth:recover.wrongCode"));
    },
    onError: (e) => {
      backToProof(ipcErrorMessage(e));
      // Our code may be too old: the message to send us is then a new one.
      if (proof === "help") void queryClient.invalidateQueries({ queryKey: ["pin-help"] });
    },
  });

  function backToProof(message: string | null) {
    setError(message);
    setProved(false);
    newPin.restart();
  }

  function switchTo(next: Proof) {
    setProof(next);
    setTyped("");
    backToProof(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!proved) return typed.trim() ? setProved(true) : setError(t(`auth:recover.required.${proof}`));
    const pin = newPin.advance();
    if (pin) mutation.mutate(pin);
  }

  if (mutation.data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="text-center">
          <h2 className="text-headline font-semibold text-neutral-900">{t("auth:recover.doneTitle")}</h2>
          <p className="mt-1 text-body text-neutral-500">
            {t(proof === "password" ? "auth:recover.doneHintPassword" : "auth:recover.doneHint")}
          </p>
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
          {proved ? t("auth:recover.pinHint") : t(`auth:recover.hints.${proof}`, { name: owner.name })}
        </p>
      </div>
      {proved ? (
        <NewPinField state={newPin} autoFocus disabled={mutation.isPending} />
      ) : proof === "password" ? (
        <PasswordInput
          key={proof}
          label={t("auth:recover.onlinePassword")}
          autoFocus
          autoComplete="current-password"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          error={error ?? undefined}
        />
      ) : (
        <>
          {proof === "help" && <AskUs owner={owner} />}
          <Input
            key={proof}
            label={proof === "help" ? t("auth:recover.help.codeLabel") : t("auth:recovery.codeLabel")}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="font-mono uppercase tracking-wider"
            placeholder={proof === "help" ? "XXXX-XXXX" : "XXXX-XXXX-XXXX-XXXX"}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            error={error ?? undefined}
          />
        </>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onBack} disabled={mutation.isPending}>
          {t("common:back")}
        </Button>
        <Button type="submit" className="flex-1" isLoading={mutation.isPending}>
          {proved && newPin.confirming ? t("auth:recover.setPin") : t("auth:changePin.next")}
        </Button>
      </div>
      {!proved && owner.hasRecoveryCode && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-center"
          onClick={() => switchTo(proof === "recoveryCode" ? withoutCode : "recoveryCode")}
        >
          {proof === "recoveryCode" ? t("auth:recover.noCode") : t("auth:recover.haveCode")}
        </Button>
      )}
    </form>
  );
}

/**
 * No internet needed on this computer: the owner's phone sends us the message (a QR code that opens
 * WhatsApp with it written), and we answer with a code. Only our team can read what it says.
 */
function AskUs({ owner }: { owner: SafeUser }) {
  const { t } = useTranslation(["auth", "common"]);
  const { copied, copy } = useCopy();
  const help = useQuery({
    queryKey: ["pin-help", owner.id],
    queryFn: () => window.api.askPinHelp(owner.id),
    staleTime: Infinity,
  });

  if (help.isError)
    return (
      <ErrorState
        compact
        title={t("auth:recover.help.failed")}
        description={ipcErrorMessage(help.error)}
        onRetry={() => void help.refetch()}
        retryLabel={t("common:tryAgain")}
        isRetrying={help.isFetching}
      />
    );
  if (!help.data) return <Skeleton className="mx-auto h-60 w-60" />;
  const text = `${t("auth:recover.help.message")}\n\n${help.data.message}`;
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-neutral-200 bg-white p-4">
      <QrCode value={whatsAppUrl(text, help.data.whatsApp)} label={t("auth:recover.help.qr")} className="h-60 w-60" />
      <p className="text-center text-body text-neutral-700">{t("auth:recover.help.scan")}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => copy(text)}>
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? t("auth:recovery.copied") : t("auth:recover.help.copy")}
      </Button>
    </div>
  );
}
