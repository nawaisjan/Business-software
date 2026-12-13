import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Save } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, Checkbox, useToast } from "@business-suite/ui";
import { ALERT_KINDS, parseAlertsOff, type AlertKind } from "@business-suite/core/client";
import type { BusinessProfile } from "@business-suite/core";
import { useErrorToast } from "../lib/use-error-toast";
import { useReportUnsaved } from "../lib/unsaved-changes";
import { useBranchCount } from "../lib/use-branch-count";

/** Settings → Notifications (plans/research/notifications.md): which types show, for the whole shop. */
export function AlertSettingsCard({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation("alerts");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const multiBranch = useBranchCount() > 1;
  const saved = parseAlertsOff(business.alertsOff);
  const [off, setOff] = React.useState<AlertKind[]>(saved);
  React.useEffect(() => setOff(parseAlertsOff(business.alertsOff)), [business.alertsOff]);
  const dirty = off.length !== saved.length || off.some((k) => !saved.includes(k));
  useReportUnsaved(dirty);

  const save = useMutation({
    mutationFn: () => window.api.updateAlertSettings({ off }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      void queryClient.invalidateQueries({ queryKey: ["alerts"] });
      toast.success(t("settings.saved"));
    },
    onError: (e) => showError(e),
  });

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("settings.title")}</CardTitle>
      </CardHeader>
      <form
        className="flex max-w-xl flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <p className="text-body text-neutral-600">{t("settings.hint")}</p>
        {ALERT_KINDS.filter(
          (kind) => (kind !== "transfers" || multiBranch) && (kind !== "fbr" || business.fbrMode !== "off"),
        ).map((kind) => (
          <Checkbox
            key={kind}
            label={t(`settings.kinds.${kind}`)}
            checked={!off.includes(kind)}
            onChange={(e) => setOff((prev) => (e.target.checked ? prev.filter((k) => k !== kind) : [...prev, kind]))}
          />
        ))}
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty} isLoading={save.isPending}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {t("settings.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
