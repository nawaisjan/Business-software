import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button, DataTable, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { formatDateLabel, formatDateTimeLabel } from "../../lib/date-range";
import { loadSalePrefill } from "../../lib/sale-prefill";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import { useDeleteReasonText } from "../../components/DeleteDialog";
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
  const reasonText = useDeleteReasonText();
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
          { key: "number", header: t("reports:sale.invoiceNumber"), render: (r) => r.invoiceNumber, mobile: "detail" },
          {
            key: "party",
            header: t("reports:sale.party"),
            render: (r) => r.partyName ?? t("common:walkInCustomer"),
            mobile: "title",
          },
          { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total), mobile: "value" },
          {
            key: "deleted",
            header: t("sales:deleted.deletedBy"),
            render: (r) => (
              <span className="flex flex-col">
                {r.deleted?.byName ?? "—"}
                {r.voidedAt && <span className="text-caption text-neutral-500">{formatDateTimeLabel(r.voidedAt)}</span>}
              </span>
            ),
            // A phone card's line is short: the name and reason here; the time and note are on the bill.
            mobileRender: (r) => r.deleted?.byName ?? "—",
            mobile: "labelled",
          },
          {
            key: "why",
            header: t("sales:deleted.why"),
            render: (r) => reasonText(r.deleted?.reason ?? null, r.deleted?.note ?? null),
            mobileRender: (r) => reasonText(r.deleted?.reason ?? null, null),
            mobile: "labelled",
          },
          {
            key: "actions",
            header: "",
            align: "end",
            mobile: "labelled",
            render: (r) =>
              r.deleted?.remadeAs ? (
                <span className="text-caption text-neutral-500">
                  {t("sales:deleted.madeAgainAs", { invoiceNumber: r.deleted.remadeAs })}
                </span>
              ) : (
                canSell && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      bringBack.mutate(r);
                    }}
                    isLoading={bringBack.isPending && bringBack.variables?.id === r.id}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {t("sales:deleted.bringBack")}
                  </Button>
                )
              ),
          },
        ]}
      />
      <SaleDetailDrawer saleId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
