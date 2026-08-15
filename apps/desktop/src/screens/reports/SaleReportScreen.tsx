import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function SaleReportScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);

  const { data } = useQuery({
    queryKey: ["reports", "sale", range.start, range.end],
    queryFn: () => window.api.getSaleReport(range.start, range.end),
  });

  return (
    <ReportShell
      title={t("reports:sale.title")}
      range={range}
      onRangeChange={setRange}
      summary={<MetricCard label={t("reports:sale.totalSales")} value={formatMoney(data?.totalAmount ?? 0)} />}
      onExport={() =>
        data &&
        exportToCsv(
          "sale-report.csv",
          [
            { header: t("common:date"), get: (r: SaleReportRow) => formatDateLabel(r.date) },
            { header: t("reports:sale.invoiceNumber"), get: (r: SaleReportRow) => r.invoiceNumber },
            { header: t("reports:sale.party"), get: (r: SaleReportRow) => r.partyName ?? t("common:walkInCustomer") },
            { header: t("common:total"), get: (r: SaleReportRow) => formatMoney(r.total) },
            { header: t("reports:sale.status"), get: (r: SaleReportRow) => r.paymentStatus },
          ],
          data.rows,
        )
      }
    >
      <DataTable<SaleReportRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
          { key: "invoice", header: t("reports:sale.invoiceNumber"), render: (r) => r.invoiceNumber },
          { key: "party", header: t("reports:sale.party"), render: (r) => r.partyName ?? t("common:walkInCustomer") },
          { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total) },
          { key: "status", header: t("reports:sale.status"), render: (r) => r.paymentStatus },
        ]}
      />
    </ReportShell>
  );
}
