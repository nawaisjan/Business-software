import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ConfirmDialog, useToast } from "@business-suite/ui";
import { FBR_CANCEL_MS, formatMoney, now } from "@business-suite/types";
import type { DeleteReasonInput, SaleDetail } from "@business-suite/core";
import { formatDateTimeLabel } from "../lib/date-range";
import { ipcErrorMessage } from "../lib/errors";
import { invalidateBusinessData } from "../lib/invalidate";
import { DeleteDialog, useSaleDeleteLines } from "./DeleteDialog";

/** What to do at FBR: its own website within 72 hours, an application after that. */
function FbrSteps({ fbr }: { fbr: NonNullable<SaleDetail["fbr"]> }) {
  const { t } = useTranslation("sales");
  const until = (fbr.sentAt ?? 0) + FBR_CANCEL_MS;
  const key = now() < until ? "inTime" : "late";
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-warning-50 px-3 py-2.5 text-neutral-800">
      <p className="font-medium">{t("fbr.cancel.hasIt")}</p>
      <ol className="list-decimal ps-5">
        <li>{t(`fbr.cancel.${key}`, { until: formatDateTimeLabel(until) })}</li>
        <li>{t("fbr.cancel.thenPress")}</li>
      </ol>
      <p>
        {t("fbr.number")} <span className="break-all font-mono font-medium">{fbr.invoiceNo}</span>
      </p>
    </div>
  );
}

/**
 * Cancel a bill FBR has (plans/research/fbr-integration.md "As built: step 3.5"): what to do on FBR's
 * website, then "I cancelled it on FBR" deletes it here. Anything that stops it here (a return, a
 * closed month) shows first, because a cancel at FBR can't be undone.
 */
export function FbrCancelDialog({ saleId, onClose }: { saleId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["sales", "common"]);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const linesOf = useSaleDeleteLines();
  const detail = useQuery({
    queryKey: ["sales", "detail", saleId],
    queryFn: () => window.api.getSaleDetail(saleId!),
    enabled: !!saleId,
  });
  const check = useQuery({
    queryKey: ["fbr-cancel-check", saleId],
    // A query must return something; the call only says no (by failing).
    queryFn: () => window.api.checkFbrCancel(saleId!).then(() => true),
    enabled: !!saleId,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const cancel = useMutation({
    mutationFn: (why?: DeleteReasonInput) => window.api.cancelFbrBill(saleId!, why),
    onSuccess: (bill) => {
      invalidateBusinessData(queryClient);
      toast.success(t("sales:fbr.cancel.done", { invoiceNumber: bill.invoiceNumber }), {
        description: t("sales:fbr.cancel.doneHint"),
        action: { label: t("common:deletedView.open"), onClick: () => navigate("/sales?view=deleted") },
      });
      close();
    },
  });
  const close = () => {
    cancel.reset();
    onClose();
  };

  const bill = detail.data;
  const failed = detail.error ?? check.error;
  const common = {
    open: saleId !== null,
    title: bill ? t("sales:fbr.cancel.title", { invoiceNumber: bill.invoiceNumber, amount: formatMoney(bill.total) }) : "",
    confirmLabel: t("sales:fbr.cancel.confirm"),
    cancelLabel: t("sales:fbr.cancel.notYet"),
    isLoading: cancel.isPending || detail.isLoading || check.isLoading,
    error: cancel.error ? ipcErrorMessage(cancel.error) : null,
  };
  const steps = bill?.fbr && <FbrSteps fbr={bill.fbr} />;

  // Already deleted here (an offline till): only FBR's side is left.
  if (bill?.voidedAt && !failed)
    return (
      <ConfirmDialog
        {...common}
        onOpenChange={(open) => !open && close()}
        description={steps}
        onConfirm={() => cancel.mutate(undefined)}
      />
    );
  return (
    <DeleteDialog
      {...common}
      intro={steps}
      changes={bill ? linesOf(bill) : undefined}
      blocked={failed ? ipcErrorMessage(failed) : null}
      onConfirm={(why) => cancel.mutate(why)}
      onClose={close}
    />
  );
}
