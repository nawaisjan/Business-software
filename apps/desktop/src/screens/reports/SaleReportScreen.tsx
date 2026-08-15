import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function SaleReportScreen() {
  const [range, setRange] = React.useState(getThisMonthRange);

  const { data } = useQuery({
    queryKey: ["reports", "sale", range.start, range.end],
    queryFn: () => window.api.getSaleReport(range.start, range.end),
  });

  return (
    <ReportShell
      title="Sale Report"
      range={range}
      onRangeChange={setRange}
      summary={<MetricCard label="Total Sales" value={formatMoney(data?.totalAmount ?? 0)} />}
      onExport={() =>
        data &&
        exportToCsv(
          "sale-report.csv",
          [
            { header: "Date", get: (r: SaleReportRow) => formatDateLabel(r.date) },
            { header: "Invoice #", get: (r: SaleReportRow) => r.invoiceNumber },
            { header: "Party", get: (r: SaleReportRow) => r.partyName ?? "Walk-in" },
            { header: "Total", get: (r: SaleReportRow) => formatMoney(r.total) },
            { header: "Status", get: (r: SaleReportRow) => r.paymentStatus },
          ],
          data.rows,
        )
      }
    >
      <DataTable<SaleReportRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "date", header: "Date", render: (r) => formatDateLabel(r.date) },
          { key: "invoice", header: "Invoice #", render: (r) => r.invoiceNumber },
          { key: "party", header: "Party", render: (r) => r.partyName ?? "Walk-in" },
          { key: "total", header: "Total", align: "end", render: (r) => formatMoney(r.total) },
          { key: "status", header: "Status", render: (r) => r.paymentStatus },
        ]}
      />
    </ReportShell>
  );
}
