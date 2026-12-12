import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput, SaleReportRow } from "@business-suite/core";
import { DeleteDialog } from "../../components/DeleteDialog";

/**
 * Delete a sale: what it puts back, in simple words, from the bill itself (items to stock, the
 * customer's khata, money out of each account), or why it can't be deleted (it has a return).
 */
export function SaleDeleteDialog({
  sale,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  sale: SaleReportRow | null;
  onClose: () => void;
  onConfirm: (why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation("sales");
  const detail = useQuery({
    queryKey: ["sales", "detail", sale?.id],
    queryFn: () => window.api.getSaleDetail(sale!.id),
    enabled: !!sale && sale.returned === 0,
  });
  const bill = detail.data;
  const units = bill?.lines.filter((l) => l.lineName == null).reduce((sum, l) => sum + l.qty, 0) ?? 0;
  const changes = bill
    ? [
        units > 0 && t("deleteSale.stockBack", { count: units }),
        bill.partyName && t("deleteSale.khataBack", { name: bill.partyName }),
        ...bill.payments.map((p) =>
          p.amount > 0
            ? t("deleteSale.moneyOut", { amount: formatMoney(p.amount), account: p.accountName })
            : t("deleteSale.moneyIn", { amount: formatMoney(-p.amount), account: p.accountName }),
        ),
        t("deleteSale.notCounted"),
      ].filter((c): c is string => !!c)
    : undefined;

  return (
    <DeleteDialog
      open={sale !== null}
      title={sale ? t("deleteSale.title", { invoiceNumber: sale.invoiceNumber, amount: formatMoney(sale.total) }) : ""}
      changes={changes}
      blocked={sale && sale.returned > 0 ? t("deleteSale.hasReturn") : null}
      isLoading={isLoading || detail.isLoading}
      error={error}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
