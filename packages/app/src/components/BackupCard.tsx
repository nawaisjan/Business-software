import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DownloadCloud, UploadCloud } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, ConfirmDialog, Skeleton, useToast } from "@business-suite/ui";
import { ipcErrorMessage } from "../lib/errors";
import { useErrorToast } from "../lib/use-error-toast";
import { QueryView } from "./QueryStates";

/** Settings → Backups (desktop only): a copy now, restore from a copy, and the automatic backups' status. */
export function BackupCard() {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();

  const backupMutation = useMutation({
    mutationFn: () => window.api.backupNow(),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      if (!("cancelled" in result)) {
        toast.success(t("settings:toast.backupCreated"), {
          description: t("settings:backup.savedTo", { path: result.path }),
        });
      }
    },
    onError: (e) => showError(e, t("settings:toast.backupFailed")),
  });

  const backupStatusQuery = useQuery({
    queryKey: ["backup-status"],
    queryFn: () => window.api.getBackupStatus(),
    refetchInterval: 60_000,
  });
  const openFolderMutation = useMutation({
    mutationFn: () => window.api.openBackupsFolder(),
    onError: (e) => showError(e, t("settings:toast.openFolderFailed")),
  });

  const [restoreConfirmOpen, setRestoreConfirmOpen] = React.useState(false);
  const restoreMutation = useMutation({
    mutationFn: () => window.api.restoreBackup(),
    // A restore relaunches the app; only a cancelled file picker comes back here.
    onSuccess: (result) => {
      if ("cancelled" in result) closeRestoreConfirm();
    },
  });
  function closeRestoreConfirm() {
    setRestoreConfirmOpen(false);
    restoreMutation.reset();
  }

  return (
    <>
      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:backup.title")}</CardTitle>
        </CardHeader>
        <p className="text-body text-neutral-500">{t("settings:backup.description")}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => backupMutation.mutate()} isLoading={backupMutation.isPending}>
            <DownloadCloud className="h-4 w-4" aria-hidden="true" />
            {t("settings:backup.backupNow")}
          </Button>
          <Button variant="outline" onClick={() => setRestoreConfirmOpen(true)}>
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            {t("settings:backup.restoreFromBackup")}
          </Button>
        </div>
        <QueryView
          query={backupStatusQuery}
          compact
          loading={
            <div className="flex flex-col gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-64" />
            </div>
          }
        >
          {(backupStatus) => (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3">
              <div className="flex flex-col gap-0.5">
                <p className="text-body font-medium text-neutral-900">{t("settings:backup.autoTitle")}</p>
                <p className="text-caption text-neutral-500">
                  {backupStatus.lastAutomaticAt
                    ? t("settings:backup.autoLast", {
                        when: new Date(backupStatus.lastAutomaticAt).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }),
                        count: backupStatus.count,
                      })
                    : t("settings:backup.autoNone")}
                </p>
                {backupStatus.lastError && (
                  <p className="text-caption text-danger-600">
                    {t("settings:backup.autoError", {
                      error: backupStatus.lastError,
                    })}
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => openFolderMutation.mutate()}
                isLoading={openFolderMutation.isPending}
              >
                {t("settings:backup.openFolder")}
              </Button>
            </div>
          )}
        </QueryView>
      </Card>

      <ConfirmDialog
        open={restoreConfirmOpen}
        onOpenChange={(open) => (open ? setRestoreConfirmOpen(true) : closeRestoreConfirm())}
        tone="danger"
        title={t("settings:backup.restoreConfirmTitle")}
        description={t("settings:backup.restoreWarning")}
        confirmLabel={t("settings:backup.restoreAndRestart")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => restoreMutation.mutate()}
        isLoading={restoreMutation.isPending}
        error={restoreMutation.error ? ipcErrorMessage(restoreMutation.error) : null}
      />
    </>
  );
}
