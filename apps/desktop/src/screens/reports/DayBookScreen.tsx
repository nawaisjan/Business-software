import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DayBookRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function DayBookScreen() {
  const [range, setRange] = React.useState(getThisMonthRange);

  const { data = [] } = useQuery({
    queryKey: ["reports", "day-book", range.start, range.end],
    queryFn: () => window.api.getDayBook(range.start, range.end),
  });

  return (
    <ReportShell
      title="Day Book"
      range={range}
      onRangeChange={setRange}
      summary={<MetricCard label="Total Transactions" value={String(data.length)} />}
      onExport={() =>
        exportToCsv(
          "day-book.csv",
          [
            { header: "Date", get: (r: DayBookRow) => formatDateLabel(r.date) },
            { header: "Type", get: (r: DayBookRow) => (r.type === "sale" ? "Sale" : "Purchase") },
            { header: "Ref #", get: (r: DayBookRow) => r.refNumber },
            { header: "Party", get: (r: DayBookRow) => r.partyName ?? "—" },
            { header: "Total", get: (r: DayBookRow) => formatMoney(r.total) },
            { header: "Status", get: (r: DayBookRow) => r.paymentStatus },
          ],
          data,
        )
      }
    >
      <DataTable<DayBookRow>
        rows={data}
        getRowId={(r) => `${r.type}-${r.id}`}
        columns={[
          { key: "date", header: "Date", render: (r) => formatDateLabel(r.date) },
          {
            key: "type",
            header: "Type",
            render: (r) => (
              <span className={r.type === "sale" ? "text-success-600" : "text-danger-600"}>
                {r.type === "sale" ? "Sale" : "Purchase"}
              </span>
            ),
          },
          { key: "ref", header: "Ref #", render: (r) => r.refNumber },
          { key: "party", header: "Party", render: (r) => r.partyName ?? "—" },
          { key: "total", header: "Total", align: "end", render: (r) => formatMoney(r.total) },
          { key: "status", header: "Status", render: (r) => r.paymentStatus },
        ]}
      />
    </ReportShell>
  );
}
