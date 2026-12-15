import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { DataTable, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";
import { loadSalePrefill } from "../../lib/sale-prefill";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import { BringBackCell, useDeletedColumns } from "../../components/DeletedView";
import { deletedBillAtFbr, FbrBadge } from "../../components/FbrBill";
import { SaleDetailDrawer } from "../../components/DocumentDrawers";

/**
 * Sales → Deleted bills (plans/research/bills.md "Deleted bills"): every bill a person deleted, with
 * who, when and why. A row opens the bill; Bring back opens a new bill filled the same way.
 */
export function DeletedSales({ rows, filtered }: { rows: SaleReportRow[]; filtered: boolean }) {
  const { t } = useTranslation(["sales", "reports", "common"]);
  const navigate = useNavigate();
  const showError = useErrorToast();
  const canSell = useCan("sales.create");
  const deletedColumns = useDeletedColumns<SaleReportRow>(
    (r) => r.deleted,
    (r) => r.voidedAt,
  );
  const [openId, setOpenId] = React.useState<string | null>(null);

  const bringBack = useMutation({
    mutationFn: async (sale: SaleReportRow) => {
      const prefill = await loadSalePrefill(sale, "copy");
      if (!prefill) throw new Error(t("reports:sale.toast.saleNotFound"));
      return prefill;
    },
    onSuccess: (prefill) => navigate("/sales/new", { state: { prefill } }),
    onError: (e) => showError(e, t("reports:sale.toast.openSaleFailed")),
  });

  return (
    <>
      <DataTable<SaleReportRow>
        className="shadow-none ring-0"
        rows={rows}
        getRowId={(r) => r.id}
        onRowClick={(r) => setOpenId(r.id)}
        emptyState={
          <EmptyState
            icon={Trash2}
            title={t("sales:deleted.emptyTitle")}
            description={t(filtered ? "reports:sale.emptyFilteredDescription" : "sales:deleted.emptyDescription")}
          />
        }
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
          {
            key: "number",
            header: t("reports:sale.invoiceNumber"),
            render: (r) => (
              <span className="flex flex-col items-start gap-1">
                {r.invoiceNumber}
                {deletedBillAtFbr(r.fbrStatus) && <FbrBadge status={r.fbrStatus} deleted />}
              </span>
            ),
            mobile: "detail",
          },
          {
            key: "party",
            header: t("reports:sale.party"),
            render: (r) => r.partyName ?? t("common:walkInCustomer"),
            mobile: "title",
          },
          { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total), mobile: "value" },
          ...deletedColumns,
          {
            key: "actions",
            header: "",
            align: "end",
            render: (r) => (
              <BringBackCell
                madeAgain={r.deleted?.remadeAs ? t("sales:deleted.madeAgainAs", { invoiceNumber: r.deleted.remadeAs }) : null}
                canBringBack={canSell}
                isLoading={bringBack.isPending && bringBack.variables?.id === r.id}
                onBringBack={() => bringBack.mutate(r)}
              />
            ),
          },
        ]}
      />
      <SaleDetailDrawer saleId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
