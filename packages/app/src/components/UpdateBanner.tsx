import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "@business-suite/ui";
import { useHost } from "../lib/host";
import { useErrorToast } from "../lib/use-error-toast";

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
  // md:mb-6 matches the page header's md:-mt-6, which would otherwise cover the banner's lower edge.
  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-info-200 bg-info-50 px-4 py-2.5 text-body text-info-900 md:mb-6 print:hidden"
    >
      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{t("update.ready", { version: status.data.version })}</span>
      <Button size="sm" variant="secondary" isLoading={restart.isPending} onClick={() => restart.mutate()}>
        {t("update.restart")}
      </Button>
    </div>
  );
}
