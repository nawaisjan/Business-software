import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { LogOut, UserRound } from "lucide-react";
import { Button } from "@business-suite/ui";
import type { SafeUser } from "@business-suite/core";
import { useSessionStore } from "../lib/session-store";
import { PinPad } from "../components/PinPad";
import { RecoverPinForm } from "./RecoverPinForm";
import { ipcErrorMessage } from "../lib/errors";
import { useHost } from "../lib/host";
import { useErrorToast } from "../lib/use-error-toast";

/** The queries App decides the screen with (App.tsx): kept across logins. */
const APP_GATES = ["onboarding-status", "users"];

export function LoginScreen() {
  const { t } = useTranslation(["auth", "common"]);
  const login = useSessionStore((s) => s.login);
  const [selected, setSelected] = React.useState<SafeUser | null>(null);
  const [pin, setPin] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [recovering, setRecovering] = React.useState(false);
  const { kind, account } = useHost();
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  // Web: a shared or borrowed computer can leave the shop (the server removes this browser).
  const signOut = useMutation({ mutationFn: () => account!.signOut(), onError: (e) => showError(e) });

  // Whenever the login screen is showing, nobody should still be logged in on the main
  // process (e.g. after the window reloads, the previous cashier's session must end).
  React.useEffect(() => {
    void window.api.logout();
  }, []);

  const { data: allUsers = [] } = useQuery({
    queryKey: ["users"],
    queryFn: () => window.api.listUsers(),
  });
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  // Only people who can log in here: not switched off, and staff of one branch only at its tills (in a
  // browser anyone, at their own branch).
  const onWeb = kind === "web";
  const users = allUsers.filter((u) => u.archivedAt == null && (onWeb || !u.branchId || u.branchId === status?.branchId));

  const mutation = useMutation({
    mutationFn: () => window.api.verifyUserPin({ userId: selected!.id, pin }),
    onSuccess: async (user) => {
      if (user) {
        // Nothing of the last person's stays on screen; the shop details are this person's (in a
        // browser, their branch) before the app opens.
        // (The shop details and staff list stay: the app needs them to stay on this screen meanwhile.)
        queryClient.removeQueries({ predicate: (q) => !APP_GATES.includes(q.queryKey[0] as string) });
        await queryClient.refetchQueries({ queryKey: ["onboarding-status"] });
        await login(user);
      } else {
        setError(t("auth:login.wrongPin"));
        setPin("");
      }
    },
    // e.g. the lockout after repeated wrong PINs ("Too many wrong PINs. Try again in 30 seconds.")
    onError: (e) => {
      setError(ipcErrorMessage(e));
      setPin("");
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    mutation.mutate();
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-neutral-50 p-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-1">
          <h1 className="text-center text-display text-neutral-900">{t("auth:login.whoIsUsing")}</h1>
          {!onWeb && status && status.branchCount > 1 && <p className="text-body text-neutral-500">{status.branch.name}</p>}
        </div>

        {selected && recovering ? (
          <RecoverPinForm
            owner={selected}
            onBack={() => {
              setRecovering(false);
              setPin("");
              setError(null);
            }}
          />
        ) : !selected ? (
          <div className="grid grid-cols-2 gap-3">
            {users.map((user) => (
              <button
                key={user.id}
                type="button"
                onClick={() => {
                  setSelected(user);
                  setError(null);
                }}
                className="flex flex-col items-center gap-2 rounded border border-neutral-300 bg-white p-4 hover:border-accent-300 hover:bg-accent-50"
              >
                <UserRound className="h-8 w-8 text-neutral-400" aria-hidden="true" />
                <span className="text-body font-medium text-neutral-900">{user.name}</span>
                <span className="text-caption text-neutral-500">{t(`settings:staff.roleLabels.${user.role}`)}</span>
              </button>
            ))}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <PinPad
              label={t("auth:login.enterPinFor", { name: selected.name })}
              value={pin}
              onChange={setPin}
              error={error}
              autoFocus
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setSelected(null);
                  setPin("");
                  setError(null);
                }}
              >
                {t("common:back")}
              </Button>
              <Button type="submit" className="flex-1" isLoading={mutation.isPending} disabled={pin.length < 4}>
                {t("auth:login.logIn")}
              </Button>
            </div>
            {/* Only the owner has a recovery code; staff ask the owner to reset their PIN. */}
            {selected.role === "owner" && selected.hasRecoveryCode && (
              <Button type="button" variant="ghost" size="sm" className="self-center" onClick={() => setRecovering(true)}>
                {t("auth:login.forgotPin")}
              </Button>
            )}
          </form>
        )}

        {account && (
          <Button variant="ghost" className="self-center" isLoading={signOut.isPending} onClick={() => signOut.mutate()}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {t("auth:login.signOutBrowser")}
          </Button>
        )}
      </div>
    </div>
  );
}
