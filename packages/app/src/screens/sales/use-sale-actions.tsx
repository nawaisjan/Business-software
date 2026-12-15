import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Ban, CircleHelp, HandCoins, Pencil, Trash2, Undo2 } from "lucide-react";
import { useToast } from "@business-suite/ui";
import type { DeleteReasonInput, SaleDetail, SaleReportRow } from "@business-suite/core";
import { useBranchName } from "../../components/BranchFilter";
import { useDeletedView } from "../../components/DeletedView";
import { FbrCancelDialog } from "../../components/FbrCancelDialog";
import type { MoreMenuItem } from "../../components/PageHeader";
import { ipcErrorMessage } from "../../lib/errors";
import { invalidateBusinessData } from "../../lib/invalidate";
import { loadSalePrefill } from "../../lib/sale-prefill";
import { useHereBranchId } from "../../lib/use-branch-count";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import type { SalePrefill } from "../SaleScreen";
import { RecordPaymentModal } from "./RecordPaymentModal";
import { SaleDeleteDialog } from "./SaleDeleteDialog";

/** What the actions need to know about a sale: a row of the list, or an opened sale. */
export type SaleActionTarget = Pick<
  SaleReportRow,
  "id" | "invoiceNumber" | "total" | "balance" | "returned" | "branchId" | "fbrStatus" | "voidedAt"
>;

export const saleActionTarget = (sale: SaleDetail): SaleActionTarget => ({
  ...sale,
  // A walk-in sale is always paid in full.
  balance: sale.owed ?? 0,
  fbrStatus: sale.fbr?.status ?? null,
});

export interface SaleActions {
  returnItems?: MoreMenuItem;
  collect?: MoreMenuItem;
  edit?: MoreMenuItem;
  /** Delete, or what stands in its place: another branch's sale, a bill FBR has. */
  others: MoreMenuItem[];
}

/**
 * What can be done with a saved sale, for the Sales list's row menu and the sale's details page, with the
 * dialogs they open. Only what this person may do with this sale is given; none on a deleted one.
 */
export function useSaleActions({ onDeleted, onOpen }: { onDeleted: () => void; onOpen: (saleId: string) => void }) {
  const { t } = useTranslation(["reports", "sales", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const { show: showDeleted } = useDeletedView();
  const canReturn = useCan("sales.return");
  const canCollect = useCan("sales.collectPayment");
  const canVoid = useCan("sales.void");
  const branchName = useBranchName();
  // A sale is voided or edited only at its own branch (its cash is in that drawer).
  const here = useHereBranchId();

  const [paymentTarget, setPaymentTarget] = React.useState<SaleActionTarget | null>(null);
  const [voidTarget, setVoidTarget] = React.useState<SaleActionTarget | null>(null);
  const [fbrCancelId, setFbrCancelId] = React.useState<string | null>(null);

  // "Edit" never voids anything here: it only opens the sale prefilled on the Sale screen.
  // The original is voided atomically when (and only if) the corrected sale is saved
  // (see replaceSale in core). Abandoning the edit leaves the original untouched.
  const editMutation = useMutation({
    mutationFn: async (sale: SaleActionTarget): Promise<SalePrefill> => {
      const prefill = await loadSalePrefill(sale, "edit");
      if (!prefill) throw new Error(t("reports:sale.toast.saleNotFound"));
      return prefill;
    },
    onSuccess: (prefill) => navigate("/sales/new", { state: { prefill } }),
    onError: (e) => showError(e, t("reports:sale.toast.openSaleFailed")),
  });

  const voidMutation = useMutation({
    mutationFn: ({ sale, why }: { sale: SaleActionTarget; why: DeleteReasonInput }) => window.api.voidSale(sale.id, why),
    onSuccess: (_, { sale }) => {
      invalidateBusinessData(queryClient);
      toast.success(t("reports:sale.toast.voided", { invoiceNumber: sale.invoiceNumber }), {
        description: t("sales:deleted.toastHint"),
        action: { label: t("common:deletedView.open"), onClick: () => showDeleted(true) },
      });
      setVoidTarget(null);
      onDeleted();
    },
  });

  /** Edit and delete, or why not: another branch's sale, a bill FBR has or may have (core refuses both). */
  function changes(sale: SaleActionTarget): Pick<SaleActions, "edit" | "others"> {
    if (!canVoid) return { others: [] };
    if (sale.branchId && here && sale.branchId !== here)
      return {
        others: [
          { label: t("reports:sale.actions.otherBranch", { branch: branchName(sale.branchId) }), icon: Pencil, disabled: true },
        ],
      };
    if (sale.fbrStatus === "sent")
      return {
        others: [{ label: t("sales:fbr.cancel.open"), icon: Ban, danger: true, onSelect: () => setFbrCancelId(sale.id) }],
      };
    if (sale.fbrStatus === "sending" || sale.fbrStatus === "unknown")
      return {
        others: [
          {
            label: t(`sales:fbr.locked.${sale.fbrStatus}`),
            icon: CircleHelp,
            disabled: sale.fbrStatus === "sending",
            onSelect: () => onOpen(sale.id),
          },
        ],
      };
    return {
      // A bill with a return can't be changed (core refuses: the return would count twice).
      edit: {
        label: sale.returned > 0 ? t("sales:deleted.hasReturnEdit") : t("common:edit"),
        icon: Pencil,
        disabled: sale.returned > 0,
        onSelect: () => editMutation.mutate(sale),
      },
      others: [{ label: t("common:delete"), icon: Trash2, danger: true, onSelect: () => setVoidTarget(sale) }],
    };
  }

  function actionsFor(sale: SaleActionTarget): SaleActions {
    if (sale.voidedAt) return { others: [] };
    return {
      returnItems: canReturn
        ? {
            label: t("reports:sale.actions.returnItems"),
            icon: Undo2,
            onSelect: () => navigate(`/returns?sale=${encodeURIComponent(sale.id)}`),
          }
        : undefined,
      collect:
        sale.balance > 0 && canCollect
          ? { label: t("reports:sale.actions.recordPayment"), icon: HandCoins, onSelect: () => setPaymentTarget(sale) }
          : undefined,
      ...changes(sale),
    };
  }

  const dialogs = (
    <>
      <RecordPaymentModal sale={paymentTarget} onClose={() => setPaymentTarget(null)} />
      <FbrCancelDialog saleId={fbrCancelId} onClose={() => setFbrCancelId(null)} />
      <SaleDeleteDialog
        sale={voidTarget}
        onClose={() => {
          setVoidTarget(null);
          voidMutation.reset();
        }}
        onConfirm={(why) => voidTarget && voidMutation.mutate({ sale: voidTarget, why })}
        isLoading={voidMutation.isPending}
        error={voidMutation.error ? ipcErrorMessage(voidMutation.error) : null}
      />
    </>
  );

  return { actionsFor, editing: editMutation.isPending, dialogs };
}
