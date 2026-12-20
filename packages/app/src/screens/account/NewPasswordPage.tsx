import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Button, Skeleton } from "@business-suite/ui";
import { formatLogin, passwordSchema } from "@business-suite/core/client";
import { PasswordInput } from "../../components/PasswordInput";
import { ipcErrorMessage } from "../../lib/errors";
import { useHost, type HostAccount } from "../../lib/host";
import { AccountLayout } from "./AccountLayout";
import { LinkProblem } from "./LinkProblem";

/** Web: the one-time link our team sends an owner who forgot the password. */
export function NewPasswordPage() {
  const { account } = useHost();
  const { token = "" } = useParams();
  return account ? <NewPassword account={account} token={token} /> : <Navigate to="/" replace />;
}

function NewPassword({ account, token }: { account: HostAccount; token: string }) {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [showErrors, setShowErrors] = React.useState(false);
  const link = useQuery({ queryKey: ["password-link", token], queryFn: () => account.readPasswordLink(token), retry: false });
  const save = useMutation({ mutationFn: () => account.resetPassword({ token, password }) });

  if (save.isSuccess)
    return (
      <AccountLayout title={t("newPassword.doneTitle")} hint={t("newPassword.doneHint")}>
        <Button className="w-full" onClick={() => navigate("/", { replace: true })}>
          {t("account.signIn")}
        </Button>
      </AccountLayout>
    );
  if (link.isError) return <LinkProblem error={link.error} onRetry={() => void link.refetch()} isRetrying={link.isFetching} />;

  const valid = passwordSchema.safeParse(password).success;
  return (
    <AccountLayout
      title={t("newPassword.title")}
      hint={link.data && t("newPassword.hint", { ...link.data, login: formatLogin(link.data.login) })}
    >
      {link.data ? (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setShowErrors(true);
            if (valid && confirm === password && !save.isPending) save.mutate();
          }}
        >
          {/* For the browser's password manager. */}
          <input type="text" autoComplete="username" value={link.data.login} readOnly hidden />
          <PasswordInput
            label={t("newPassword.password")}
            autoFocus
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={t("account.passwordHint")}
            error={showErrors && !valid ? t("account.passwordTooShort") : undefined}
          />
          <PasswordInput
            label={t("account.confirmPassword")}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={showErrors && confirm !== password ? t("account.passwordMismatch") : undefined}
          />
          {save.error && (
            <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
              {ipcErrorMessage(save.error)}
            </p>
          )}
          <Button type="submit" isLoading={save.isPending}>
            {t("newPassword.save")}
          </Button>
        </form>
      ) : (
        <Skeleton className="h-48 w-full" />
      )}
    </AccountLayout>
  );
}
