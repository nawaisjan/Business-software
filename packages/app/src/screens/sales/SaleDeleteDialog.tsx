import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput } from "@business-suite/core";
import { DeleteDialog, useSaleDeleteLines } from "../../components/DeleteDialog";
import type { SaleActionTarget } from "./use-sale-actions";

/**
 * Delete a sale: what it puts back, in simple words, from the bill itself, or why it can't be deleted (it has a return).
 */
export function SaleDeleteDialog({
  sale,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  sale: SaleActionTarget | null;
  onClose: () => void;
  onConfirm: (why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation("sales");
  const linesOf = useSaleDeleteLines();
  const detail = useQuery({
    queryKey: ["sales", "detail", sale?.id],
    queryFn: () => window.api.getSaleDetail(sale!.id),
    enabled: !!sale && sale.returned === 0,
  });

  return (
    <DeleteDialog
      open={sale !== null}
      title={sale ? t("deleteSale.title", { invoiceNumber: sale.invoiceNumber, amount: formatMoney(sale.total) }) : ""}
      changes={detail.data ? linesOf(detail.data) : undefined}
      blocked={sale && sale.returned > 0 ? t("deleteSale.hasReturn") : null}
      isLoading={isLoading || detail.isLoading}
      error={error}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
