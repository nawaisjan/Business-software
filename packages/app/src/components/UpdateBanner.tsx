import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "@business-suite/ui";
import { useHost } from "../lib/host";
import { useErrorToast } from "../lib/use-error-toast";
import { AppBanner } from "./AppBanner";

/** The app downloads updates on its own; look every few minutes whether one is ready. */
const REFRESH_MS = 10 * 60_000;

/**
 * Desktop, once a new version has downloaded: it installs when the app closes, or now with a
 * restart. Never forced, so a sale in progress is never cut off.
 */
export function UpdateBanner() {
  const { t } = useTranslation("common");
  const host = useHost();
  const showError = useErrorToast();
  const status = useQuery({
    queryKey: ["update-status"],
    queryFn: () => window.api.getUpdateStatus(),
    enabled: host.kind === "desktop",
    refetchInterval: REFRESH_MS,
  });
  const restart = useMutation({
    mutationFn: () => window.api.installUpdate(),
    onError: (e) => showError(e, t("update.restartFailed")),
  });
  if (status.data?.state !== "ready") return null;
  return (
    <AppBanner
      tone="info"
      icon={Download}
      action={
        <Button size="sm" variant="secondary" isLoading={restart.isPending} onClick={() => restart.mutate()}>
          {t("update.restart")}
        </Button>
      }
    >
      {t("update.ready", { version: status.data.version })}
    </AppBanner>
  );
}
