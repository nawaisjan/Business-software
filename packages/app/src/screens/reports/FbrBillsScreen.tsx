import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CircleCheck } from "lucide-react";
import { DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { FbrBillRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { SaleDetailDrawer } from "../../components/DocumentDrawers";
import { FbrBadge } from "../../components/FbrBill";
import { csvMoney } from "../../lib/csv";
import { formatDateTimeLabel } from "../../lib/date-range";
import { downloadTable } from "../../lib/spreadsheet";

/** Reports → FBR bills (plans/research/fbr-integration.md §4): every bill FBR doesn't have yet, and deleted ones it still has, oldest first. */
export function FbrBillsScreen() {
  const { t } = useTranslation(["sales", "reports", "common"]);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const query = useQuery({ queryKey: ["fbr-bills"], queryFn: () => window.api.listFbrBills() });
  const { data } = query;

  const columns = [
    { header: t("common:date"), get: (r: FbrBillRow) => formatDateTimeLabel(r.createdAt) },
    { header: t("reports:sale.invoiceNumber"), get: (r: FbrBillRow) => r.invoiceNumber },
    { header: t("reports:sale.party"), get: (r: FbrBillRow) => r.partyName ?? t("common:walkInCustomer") },
    { header: t("common:total"), get: (r: FbrBillRow) => csvMoney(r.total) },
    { header: t("sales:fbr.bills.status"), get: (r: FbrBillRow) => t(`sales:fbr.bills.state.${r.fbrStatus}`) },
    { header: t("sales:fbr.bills.reason"), get: (r: FbrBillRow) => r.fbrError ?? "" },
  ];

  return (
    <ReportShell
      title={t("sales:fbr.bills.title")}
      query={query}
      skeleton={{ cards: 3, columns: 5 }}
      summary={
        <StatCard className="sm:grid-cols-3">
          <Stat
            label={t("sales:fbr.bills.failed")}
            value={data?.counts.failed ?? 0}
            tone={data?.counts.failed ? "negative" : "neutral"}
          />
          <Stat
            label={t("sales:fbr.bills.unknown")}
            value={data?.counts.unknown ?? 0}
            tone={data?.counts.unknown ? "negative" : "neutral"}
          />
          <Stat label={t("sales:fbr.bills.waiting")} value={data?.counts.waiting ?? 0} />
        </StatCard>
      }
      onExport={(format) => data && downloadTable("fbr-bills", columns, data.rows, format)}
    >
      <DataTable<FbrBillRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        onRowClick={(r) => setOpenId(r.id)}
        emptyState={
          <EmptyState icon={CircleCheck} title={t("sales:fbr.bills.emptyTitle")} description={t("sales:fbr.bills.emptyText")} />
        }
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateTimeLabel(r.createdAt) },
          {
            key: "number",
            header: t("reports:sale.invoiceNumber"),
            // A real button, so the bill opens from the keyboard too.
            render: (r) => (
              <button
                type="button"
                className="font-medium text-neutral-900 hover:text-accent-700 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenId(r.id);
                }}
              >
                {r.invoiceNumber}
              </button>
            ),
          },
          {
            key: "party",
            mobile: "title",
            header: t("reports:sale.party"),
            render: (r) => r.partyName ?? t("common:walkInCustomer"),
          },
          {
            key: "status",
            header: t("sales:fbr.bills.status"),
            render: (r) => (
              <span className="flex flex-col items-start gap-1">
                <FbrBadge status={r.fbrStatus} deleted={r.deleted} />
                {r.fbrError && <span className="line-clamp-2 text-caption text-neutral-500">{r.fbrError}</span>}
              </span>
            ),
          },
          { key: "total", mobile: "value", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total) },
        ]}
      />
      <SaleDetailDrawer saleId={openId} onClose={() => setOpenId(null)} />
    </ReportShell>
  );
}
