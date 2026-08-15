import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DayBookRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function DayBookScreen() {
  const { t } = useTranslation(["reports", "nav", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);

  const { data = [] } = useQuery({
    queryKey: ["reports", "day-book", range.start, range.end],
    queryFn: () => window.api.getDayBook(range.start, range.end),
  });

  return (
    <ReportShell
      title={t("reports:dayBook.title")}
      range={range}
      onRangeChange={setRange}
      summary={<MetricCard label={t("reports:dayBook.totalTransactions")} value={String(data.length)} />}
      onExport={() =>
        exportToCsv(
          "day-book.csv",
          [
            { header: t("common:date"), get: (r: DayBookRow) => formatDateLabel(r.date) },
            { header: t("reports:dayBook.type"), get: (r: DayBookRow) => (r.type === "sale" ? t("nav:sale") : t("nav:purchase")) },
            { header: t("reports:dayBook.refNumber"), get: (r: DayBookRow) => r.refNumber },
            { header: t("reports:dayBook.party"), get: (r: DayBookRow) => r.partyName ?? "—" },
            { header: t("common:total"), get: (r: DayBookRow) => formatMoney(r.total) },
            { header: t("reports:dayBook.status"), get: (r: DayBookRow) => r.paymentStatus },
          ],
          data,
        )
      }
    >
      <DataTable<DayBookRow>
        rows={data}
        getRowId={(r) => `${r.type}-${r.id}`}
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
          {
            key: "type",
            header: t("reports:dayBook.type"),
            render: (r) => (
              <span className={r.type === "sale" ? "text-success-600" : "text-danger-600"}>
                {r.type === "sale" ? t("nav:sale") : t("nav:purchase")}
              </span>
            ),
          },
          { key: "ref", header: t("reports:dayBook.refNumber"), render: (r) => r.refNumber },
          { key: "party", header: t("reports:dayBook.party"), render: (r) => r.partyName ?? "—" },
          { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total) },
          { key: "status", header: t("reports:dayBook.status"), render: (r) => r.paymentStatus },
        ]}
      />
    </ReportShell>
  );
}
