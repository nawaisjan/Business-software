import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput, ReturnKind } from "@business-suite/core";
import { DeleteDialog, ENTRY_DELETE_REASONS, useDeleteEffectLines } from "../../components/DeleteDialog";
import { ipcErrorMessage } from "../../lib/errors";

export interface ReturnToDelete {
  kind: ReturnKind;
  id: string;
  amount: number;
  partyName: string | null;
}

/**
 * Delete a sale return or a return to the supplier (plans/research/bills.md "Deleted bills"):
 * the goods go back, the refund is undone, and the bill's items can be returned again.
 */
export function ReturnDeleteDialog({
  target,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  target: ReturnToDelete | null;
  onClose: () => void;
  onConfirm: (why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation("returns");
  const effectLines = useDeleteEffectLines();
  const kind = target?.kind;
  const id = target?.id;
  const check = useQuery({
    queryKey: ["returns", "delete-check", kind, id],
    queryFn: () => window.api.checkReturnDelete(kind!, id!),
    enabled: !!id,
  });
  const detail = useQuery({
    queryKey: ["returns", "detail", kind, id],
    queryFn: async () => {
      if (kind === "sale") {
        const d = await window.api.getSaleReturnDetail(id!);
        return d && { ...d, restocked: d.lines.filter((l) => l.restock).reduce((sum, l) => sum + l.qty, 0) };
      }
      const d = await window.api.getPurchaseReturnDetail(id!);
      return d && { ...d, restocked: d.lines.reduce((sum, l) => sum + l.qty, 0) };
    },
    enabled: !!id,
  });
  const ret = detail.data;
  const changes =
    ret && check.data
      ? [
          ret.restocked > 0 && t(kind === "sale" ? "deleteReturn.stockOut" : "deleteReturn.stockIn", { count: ret.restocked }),
          ret.refundMethod === "khata" && ret.partyName && t("deleteReturn.khataBack", { name: ret.partyName }),
          ret.refundMethod === "exchange" && t("deleteReturn.creditCancelled"),
          ...effectLines(check.data),
          t("deleteReturn.returnAgain"),
        ].filter((c): c is string => !!c)
      : undefined;

  return (
    <DeleteDialog
      open={target !== null}
      title={
        target
          ? t(target.kind === "sale" ? "deleteReturn.titleSale" : "deleteReturn.titlePurchase", {
              amount: formatMoney(target.amount),
              name: target.partyName ?? t("deleteReturn.noName"),
            })
          : ""
      }
      changes={changes}
      reasons={ENTRY_DELETE_REASONS}
      blocked={check.data?.blocked ?? null}
      isLoading={isLoading || check.isLoading || detail.isLoading}
      error={error ?? (check.error || detail.error ? ipcErrorMessage(check.error ?? detail.error) : null)}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
