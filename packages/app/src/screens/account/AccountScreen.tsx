import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Input } from "@business-suite/ui";
import { parseLogin, passwordSchema } from "@business-suite/core/client";
import { ipcErrorMessage } from "../../lib/errors";
import { ContactUs } from "../../components/HowToPay";
import { PasswordInput } from "../../components/PasswordInput";
import { rememberSignUp, savedSignUp } from "../onboarding/onboarding-state";
import type { HostAccount } from "../../lib/host";
import { AccountLayout } from "./AccountLayout";

type Mode = "signIn" | "create";

/**
 * The web app's front door (plans/research/web-app.md): the owner signs this browser in to the
 * shop with a mobile number or email and a password, or creates the shop (the login first, then
 * the same setup wizard as the desktop). Staff then pick their name and PIN, as on a till.
 */
export function AccountScreen({ account }: { account: HostAccount }) {
  const { t } = useTranslation("auth");
  // A page refreshed mid sign-up, or our team's link, opens "Create your shop" with the login filled in.
  const [{ signUpLogin: resumeLogin, invite }] = React.useState(savedSignUp);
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
    rememberSignUp({ signUpLogin: login.trim() });
    account.startSignUp({ login: login.trim(), password, invite });
  }

  return (
    <AccountLayout
      title={mode === "signIn" ? t("account.signInTitle") : t("account.createTitle")}
      hint={mode === "signIn" ? t("account.signInHint") : t("account.createHint")}
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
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
        {mode === "signIn" && <ForgotPassword account={account} />}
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
    </AccountLayout>
  );
}

/** Our team sends a link to choose a new password; this says how to ask for it. */
function ForgotPassword({ account }: { account: HostAccount }) {
  const { t } = useTranslation("auth");
  const [open, setOpen] = React.useState(false);
  const contact = useQuery({ queryKey: ["contact"], queryFn: () => account.contact(), enabled: open });
  if (!open)
    return (
      <Button type="button" variant="ghost" size="sm" className="self-center" onClick={() => setOpen(true)}>
        {t("account.forgotPassword")}
      </Button>
    );
  return (
    <div role="status" className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
      <p className="text-body text-neutral-700">{t("account.forgotPasswordHint")}</p>
      {contact.data?.whatsApp && <ContactUs whatsApp={contact.data.whatsApp} text={t("account.forgotPasswordMessage")} />}
    </div>
  );
}
