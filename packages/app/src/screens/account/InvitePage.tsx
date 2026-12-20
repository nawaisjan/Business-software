import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Button, Skeleton } from "@business-suite/ui";
import { formatLogin } from "@business-suite/core/client";
import { useHost, type HostAccount } from "../../lib/host";
import { rememberSignUp } from "../onboarding/onboarding-state";
import { AccountLayout } from "./AccountLayout";
import { LinkProblem } from "./LinkProblem";

/** Web: our team's link for a new owner. "Create your shop" opens with what we already know filled in. */
export function InvitePage() {
  const { account } = useHost();
  const { token = "" } = useParams();
  if (!account) return <Navigate to="/" replace />;
  return account.status === "signedOut" ? <Invite account={account} token={token} /> : <AlreadySignedIn />;
}

function Invite({ account, token }: { account: HostAccount; token: string }) {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => account.readInvite(token), retry: false });
  const { data } = invite;

  if (invite.isError)
    return <LinkProblem error={invite.error} onRetry={() => void invite.refetch()} isRetrying={invite.isFetching} />;
  return (
    <AccountLayout
      title={t("invite.title", { name: data?.ownerName ?? "" })}
      hint={data && t("invite.hint", { shop: data.shopName })}
    >
      {data ? (
        <Button
          className="w-full"
          onClick={() => {
            rememberSignUp({
              signUpLogin: formatLogin(data.login),
              invite: token,
              businessName: data.shopName,
              ownerName: data.ownerName,
            });
            navigate("/", { replace: true });
          }}
        >
          {t("invite.start")}
        </Button>
      ) : (
        <Skeleton className="h-12 w-full" />
      )}
    </AccountLayout>
  );
}

/** The link is for a new shop; this browser already has one. */
function AlreadySignedIn() {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  return (
    <AccountLayout title={t("invite.signedInTitle")} hint={t("invite.signedInHint")}>
      <Button className="w-full" onClick={() => navigate("/", { replace: true })}>
        {t("link.openApp")}
      </Button>
    </AccountLayout>
  );
}
