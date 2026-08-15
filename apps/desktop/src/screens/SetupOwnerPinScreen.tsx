import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { KeyRound } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import { useSessionStore } from "../lib/session-store";

/**
 * Shown exactly once, right after onboarding — before this, there's a business but no
 * users row at all, so nothing else in the app (which now requires a logged-in user)
 * can function yet.
 */
export function SetupOwnerPinScreen() {
  const { t } = useTranslation(["auth", "common"]);
  const queryClient = useQueryClient();
  const login = useSessionStore((s) => s.login);
  const [name, setName] = React.useState("");
  const [pin, setPin] = React.useState("");
  const [confirmPin, setConfirmPin] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => window.api.createUser({ name: name.trim(), role: "owner", pin }),
    onSuccess: (user) => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      login(user);
    },
    onError: () => setError(t("auth:setupPin.genericError")),
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setError(t("auth:setupPin.pinTooShort"));
      return;
    }
    if (pin !== confirmPin) {
      setError(t("auth:setupPin.pinMismatch"));
      return;
    }
    mutation.mutate();
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-neutral-50 p-6">
      <form onSubmit={handleSubmit} className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-50">
            <KeyRound className="h-7 w-7 text-accent-600" aria-hidden="true" />
          </div>
          <h1 className="text-display text-neutral-900">{t("auth:setupPin.title")}</h1>
          <p className="text-body text-neutral-500">{t("auth:setupPin.subtitle")}</p>
        </div>
        <Input
          label={t("auth:setupPin.yourName")}
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label={t("auth:setupPin.pin")}
          type="password"
          inputMode="numeric"
          required
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          hint={t("auth:setupPin.pinHint")}
        />
        <Input
          label={t("auth:setupPin.confirmPin")}
          type="password"
          inputMode="numeric"
          required
          value={confirmPin}
          onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          error={error ?? undefined}
        />
        <Button type="submit" size="lg" isLoading={mutation.isPending} disabled={!name.trim()}>
          {t("common:continue")}
        </Button>
      </form>
    </div>
  );
}
