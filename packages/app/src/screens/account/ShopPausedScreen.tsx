import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, ErrorState, Skeleton } from "@business-suite/ui";
import { HowToPay } from "../../components/HowToPay";
import { ipcErrorMessage } from "../../lib/errors";
import type { HostAccount } from "../../lib/host";
import { useErrorToast } from "../../lib/use-error-toast";
import { AccountLayout } from "./AccountLayout";

const CHECK_EVERY_MS = 30_000;

/**
 * Web, a shop that is stopped (not paid): how to pay, and that nothing is lost. It opens again by
 * itself soon after the payment is recorded, with the same person still logged in.
 */
export function ShopPausedScreen({ account }: { account: HostAccount }) {
  const { t } = useTranslation(["plan", "auth", "common"]);
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const standing = useQuery({
    queryKey: ["shop-standing"],
    queryFn: () => window.api.getShopStanding(),
    refetchInterval: CHECK_EVERY_MS,
    staleTime: 0, // what was known before it was stopped doesn't count
  });
  const signOut = useMutation({ mutationFn: () => account.signOut(), onError: (e) => showError(e) });

  const { data, isFetchedAfterMount } = standing;
  const isOpen = isFetchedAfterMount && !!data && data.status !== "stopped";
  const { resume } = account;
  React.useEffect(() => {
    if (!isOpen) return;
    void queryClient.invalidateQueries({ refetchType: "none" }); // what it refused meanwhile is asked again
    resume();
  }, [isOpen, resume, queryClient]);

  return (
    <AccountLayout title={t("plan:paused.title")} hint={t("plan:paused.hint")}>
      <div className="flex flex-col gap-6">
        {data ? (
          <HowToPay standing={data} />
        ) : standing.isError ? (
          <ErrorState
            compact
            title={t("plan:paused.loadFailed")}
            description={ipcErrorMessage(standing.error)}
            onRetry={() => void standing.refetch()}
            retryLabel={t("common:tryAgain")}
            isRetrying={standing.isFetching}
          />
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
        <div className="flex flex-wrap gap-2 border-t border-neutral-200 pt-4">
          {data && (
            <Button variant="outline" isLoading={standing.isFetching} onClick={() => void standing.refetch()}>
              {t("plan:paused.check")}
            </Button>
          )}
          <Button variant="ghost" isLoading={signOut.isPending} onClick={() => signOut.mutate()}>
            {t("auth:login.signOutBrowser")}
          </Button>
        </div>
      </div>
    </AccountLayout>
  );
}
