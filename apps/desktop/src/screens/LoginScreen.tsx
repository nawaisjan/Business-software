import * as React from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { UserRound } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import type { SafeUser } from "@business-suite/core";
import { useSessionStore } from "../lib/session-store";

export function LoginScreen() {
  const { t } = useTranslation(["auth", "common"]);
  const login = useSessionStore((s) => s.login);
  const [selected, setSelected] = React.useState<SafeUser | null>(null);
  const [pin, setPin] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const { data: users = [] } = useQuery({
    queryKey: ["users"],
    queryFn: () => window.api.listUsers(),
  });

  const mutation = useMutation({
    mutationFn: () => window.api.verifyUserPin({ userId: selected!.id, pin }),
    onSuccess: (user) => {
      if (user) {
        login(user);
      } else {
        setError(t("auth:login.wrongPin"));
        setPin("");
      }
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
        <h1 className="text-center text-display text-neutral-900">{t("auth:login.whoIsUsing")}</h1>

        {!selected ? (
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
                <span className="text-caption capitalize text-neutral-500">{user.role}</span>
              </button>
            ))}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <p className="text-center text-body text-neutral-700">
              {t("auth:login.enterPinFor", { name: selected.name })}
            </p>
            <Input
              label={t("auth:setupPin.pin")}
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              error={error ?? undefined}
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
          </form>
        )}
      </div>
    </div>
  );
}
