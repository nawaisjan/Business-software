import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Save, TriangleAlert } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, Checkbox, Input, useToast } from "@business-suite/ui";
import type { BusinessProfile } from "@business-suite/core";
import { useErrorToast } from "../lib/use-error-toast";
import { dateInputValue, parseDateInputEnd } from "../lib/date-range";
import { useReportUnsaved } from "../lib/unsaved-changes";

/**
 * Settings → Books (plans/research/accounting.md, step 7): the month lock ("Books closed up to")
 * and the accountant tools switch. Reopening a closed month asks why.
 */
export function BooksSettingsCard({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation("accountant");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [tools, setTools] = React.useState(business.accountantTools);
  const [closedThrough, setClosedThrough] = React.useState(business.booksClosedThrough);
  const [reason, setReason] = React.useState("");
  React.useEffect(() => {
    setTools(business.accountantTools);
    setClosedThrough(business.booksClosedThrough);
    setReason("");
  }, [business.accountantTools, business.booksClosedThrough]);

  const reopens = business.booksClosedThrough != null && (closedThrough ?? 0) < business.booksClosedThrough;
  const dirty = tools !== business.accountantTools || closedThrough !== business.booksClosedThrough;
  useReportUnsaved(dirty);
  const late = useQuery({
    queryKey: ["books-after-closing", business.booksClosedThrough],
    queryFn: () => window.api.getJournal({ afterClosing: true }),
    enabled: business.booksClosedThrough != null,
  });
  const lateCount = late.data?.entries.length ?? 0;

  const save = useMutation({
    mutationFn: () =>
      window.api.updateBooksSettings({
        accountantTools: tools,
        closedThrough,
        reason: reopens ? reason : undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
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
        className="flex max-w-xl flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Input
          type="date"
          label={t("settings.closedThrough")}
          hint={t("settings.closedHint")}
          value={closedThrough == null ? "" : dateInputValue(closedThrough)}
          onChange={(e) => {
            const end = parseDateInputEnd(e.target.value);
            setClosedThrough(end == null ? null : end - 1);
          }}
        />
        {closedThrough != null && (
          <Button type="button" variant="secondary" className="self-start" onClick={() => setClosedThrough(null)}>
            {t("settings.openAll")}
          </Button>
        )}
        {reopens && (
          <Input
            label={t("settings.reason")}
            hint={t("settings.reasonHint")}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {lateCount > 0 && (
          <p className="flex items-start gap-2 text-body text-warning-700" role="status">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {t("settings.afterClosing", { count: lateCount })}{" "}
              {business.accountantTools && (
                <Link className="font-medium underline" to="/reports/journal?view=afterClosing">
                  {t("settings.seeThem")}
                </Link>
              )}
            </span>
          </p>
        )}
        <Checkbox
          label={t("settings.tools")}
          hint={t("settings.toolsHint")}
          checked={tools}
          onChange={(e) => setTools(e.target.checked)}
        />
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty || (reopens && !reason.trim())} isLoading={save.isPending}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {t("settings.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
