import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Cloud, ShieldCheck, Store } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import { parseLogin, passwordSchema } from "@business-suite/core/client";
import { ipcErrorMessage } from "../../lib/errors";
import { PasswordInput } from "../../components/PasswordInput";
import { rememberSignUpLogin, savedSignUpLogin } from "../onboarding/onboarding-state";
import type { HostAccount } from "../../lib/host";

type Mode = "signIn" | "create";

/**
 * The web app's front door (plans/research/web-app.md): the owner signs this browser in to the
 * shop with a mobile number or email and a password, or creates the shop (the login first, then
 * the same setup wizard as the desktop). Staff then pick their name and PIN, as on a till.
 */
export function AccountScreen({ account }: { account: HostAccount }) {
  const { t } = useTranslation("auth");
  // A page refreshed mid sign-up comes back to "Create your shop" with the login filled in.
  const [resumeLogin] = React.useState(savedSignUpLogin);
  const [mode, setMode] = React.useState<Mode>(resumeLogin ? "create" : "signIn");
  const [login, setLogin] = React.useState(resumeLogin ?? "");
  const [password, setPassword] = React.useState("");
  const [showErrors, setShowErrors] = React.useState(false);

  const queryClient = useQueryClient();
  const signIn = useMutation({
    mutationFn: () => {
      // Nothing cached before sign-in (e.g. "no shop yet" from a cancelled sign-up) may show for this shop.
      queryClient.removeQueries();
      return account.signIn({ login: login.trim(), password });
    },
  });

  const loginError = showErrors && !parseLogin(login) ? t("account.loginInvalid") : undefined;
  const passwordIssue = mode === "create" ? passwordSchema.safeParse(password).error?.issues[0] : undefined;
  const passwordError = !showErrors
    ? undefined
    : !password
      ? t("account.passwordRequired")
      : passwordIssue
        ? t("account.passwordTooShort")
        : undefined;

  function switchMode(next: Mode) {
    setMode(next);
    setShowErrors(false);
    signIn.reset();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!parseLogin(login) || !password) return;
    if (mode === "signIn") return signIn.mutate();
    if (passwordIssue) return;
    rememberSignUpLogin(login.trim());
    account.startSignUp({ login: login.trim(), password });
  }

  return (
    <div className="grid min-h-screen w-full bg-neutral-50 lg:grid-cols-[minmax(20rem,2fr)_3fr]">
      <aside className="hidden flex-col justify-between bg-sidebar px-10 py-10 text-white lg:flex">
        <div>
          <p className="text-headline font-semibold">Business Suite</p>
          <p className="mt-1 text-body text-sidebar-muted">{t("account.tagline")}</p>
        </div>
        <ul className="flex flex-col gap-5">
          {(
            [
              [Store, "pointShop"],
              [Cloud, "pointAnywhere"],
              [ShieldCheck, "pointSafe"],
            ] as const
          ).map(([Icon, key]) => (
            <li key={key} className="flex items-start gap-3">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-white/80" aria-hidden="true" />
              <span className="text-body text-white/90">{t(`account.${key}`)}</span>
            </li>
          ))}
        </ul>
      </aside>

      <main className="flex">
        <div className="m-auto w-full max-w-md px-6 py-12">
          <p className="mb-8 text-headline font-semibold text-neutral-900 lg:hidden">Business Suite</p>
          <h1 className="text-display text-neutral-900">
            {mode === "signIn" ? t("account.signInTitle") : t("account.createTitle")}
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            {mode === "signIn" ? t("account.signInHint") : t("account.createHint")}
          </p>

          <form noValidate onSubmit={submit} className="mt-8 flex flex-col gap-4">
            <Input
              label={t("account.login")}
              autoFocus={!resumeLogin}
              autoComplete="username"
              inputMode="email"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder={t("account.loginPlaceholder")}
              error={loginError}
            />
            <PasswordInput
              label={t("account.password")}
              autoFocus={!!resumeLogin}
              autoComplete={mode === "signIn" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint={mode === "create" ? t("account.passwordHint") : undefined}
              error={passwordError}
            />
            {signIn.error && (
              <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
                {ipcErrorMessage(signIn.error)}
              </p>
            )}
            <Button type="submit" isLoading={signIn.isPending}>
              {mode === "signIn" ? t("account.signIn") : t("account.continue")}
            </Button>
          </form>

          <p className="mt-6 text-center text-body text-neutral-600">
            {mode === "signIn" ? t("account.newHere") : t("account.haveAccount")}{" "}
            <button
              type="button"
              className="font-medium text-accent-700 hover:underline"
              onClick={() => switchMode(mode === "signIn" ? "create" : "signIn")}
            >
              {mode === "signIn" ? t("account.createShop") : t("account.signIn")}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
