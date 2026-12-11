import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { KeyRound } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import { useSessionStore } from "../lib/session-store";
import { ipcErrorMessage } from "../lib/errors";
import { NewPinField, useNewPin } from "../components/NewPinField";

/**
 * Only for a shop that exists without any staff (set up before onboarding created the owner
 * itself): asks for the owner's name and PIN once, then opens the app.
 */
export function SetupOwnerPinScreen() {
  const { t } = useTranslation(["auth", "common"]);
  const queryClient = useQueryClient();
  const login = useSessionStore((s) => s.login);
  const [name, setName] = React.useState("");
  const pinState = useNewPin();

  const mutation = useMutation({
    // Create the owner, then log in through the main process: it only trusts a session
    // started by a real PIN check, so a renderer-only login would be refused everywhere.
    mutationFn: async (pin: string) => {
      const created = await window.api.createUser({ name: name.trim(), role: "owner", pin });
      const loggedIn = await window.api.verifyUserPin({ userId: created.id, pin });
      if (!loggedIn) throw new Error(t("auth:setupPin.genericError"));
      return loggedIn;
    },
    onSuccess: async (user) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      await login(user);
    },
  });

  function submit() {
    if (!name.trim()) return;
    const pin = pinState.advance();
    if (pin) mutation.mutate(pin);
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-neutral-50 p-6">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex w-full max-w-sm flex-col gap-6"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-50">
            <KeyRound className="h-7 w-7 text-accent-600" aria-hidden="true" />
          </div>
          <h1 className="text-display text-neutral-900">{t("auth:setupPin.title")}</h1>
          <p className="text-body text-neutral-500">{t("auth:setupPin.subtitle")}</p>
        </div>
        <Input label={t("auth:setupPin.yourName")} required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        <NewPinField state={pinState} disabled={mutation.isPending} />
        {mutation.error && (
          <p role="alert" className="text-center text-caption text-danger-600">
            {ipcErrorMessage(mutation.error, t("auth:setupPin.genericError"))}
          </p>
        )}
        <Button type="submit" size="lg" isLoading={mutation.isPending} disabled={!name.trim()}>
          {t("common:continue")}
        </Button>
      </form>
    </div>
  );
}
