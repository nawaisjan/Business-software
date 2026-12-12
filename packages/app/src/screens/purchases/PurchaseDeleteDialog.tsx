import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput, PurchaseListRow } from "@business-suite/core";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "../../components/DeleteDialog";
import { ipcErrorMessage } from "../../lib/errors";

/**
 * Delete a purchase (plans/research/bills.md "Deleted bills"): what it undoes in simple words —
 * stock out, the supplier's khata, money back into each account, stock that goes below zero
 * because some was sold — or why it can't be deleted.
 */
export function PurchaseDeleteDialog({
  purchase,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  purchase: PurchaseListRow | null;
  onClose: () => void;
  onConfirm: (why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation("purchases");
  const id = purchase?.id;
  const check = useQuery({
    queryKey: ["purchases", "delete-check", id],
    queryFn: () => window.api.checkPurchaseDelete(id!),
    enabled: !!id,
  });
  const detail = useQuery({
    queryKey: ["purchases", "detail", id],
    queryFn: () => window.api.getPurchaseDetail(id!),
    enabled: !!id,
  });
  const bill = detail.data;
  const units = bill?.lines.reduce((sum, l) => sum + l.qty, 0) ?? 0;
  const changes =
    bill && check.data
      ? [
          t("deletePurchase.stockOut", { count: units }),
          ...check.data.belowZero.map((b) => t("deletePurchase.belowZero", { name: b.name, after: b.after })),
          bill.partyName && t("deletePurchase.khataBack", { name: bill.partyName }),
          ...check.data.paid.map((p) => t("deletePurchase.moneyBack", { amount: formatMoney(p.amount), account: p.account })),
          t("deletePurchase.notCounted"),
        ].filter((c): c is string => !!c)
      : undefined;

  return (
    <DeleteDialog
      open={purchase !== null}
      title={
        purchase
          ? t("deletePurchase.title", { amount: formatMoney(purchase.total), name: purchase.partyName ?? t("cashPurchase") })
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
