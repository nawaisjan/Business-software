import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BookOpen } from "lucide-react";
import { DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DayBookRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";

export function DayBookScreen() {
  const { t } = useTranslation(["reports", "nav", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);

  const dayBookQuery = useQuery({
    queryKey: ["reports", "day-book", range.start, range.end],
    queryFn: () => window.api.getDayBook(range.start, range.end),
  });
  const data = dayBookQuery.data ?? [];

  const typeLabel = (r: DayBookRow) =>
    r.type === "sale" || r.type === "purchase" ? t(`nav:${r.type}`) : t(`reports:dayBook.types.${r.type}`);

  return (
    <ReportShell
      title={t("reports:dayBook.title")}
      range={range}
      onRangeChange={setRange}
      query={dayBookQuery}
      skeleton={{ cards: 1, columns: 6 }}
      summary={
        <StatCard>
          <Stat label={t("reports:dayBook.totalTransactions")} value={String(data.length)} />
        </StatCard>
      }
      onExport={(format) =>
        downloadTable(
          "day-book",
          [
            {
              header: t("common:date"),
              get: (r: DayBookRow) => formatDateLabel(r.date),
            },
            {
              header: t("reports:dayBook.type"),
              get: (r: DayBookRow) => typeLabel(r),
            },
            {
              header: t("reports:dayBook.refNumber"),
              get: (r: DayBookRow) => r.refNumber,
            },
            {
              header: t("reports:dayBook.party"),
              get: (r: DayBookRow) => r.partyName ?? "—",
            },
            {
              header: t("common:total"),
              get: (r: DayBookRow) => csvMoney(r.total),
            },
            {
              header: t("reports:dayBook.status"),
              get: (r: DayBookRow) => r.paymentStatus,
            },
          ],
          data,
          format,
        )
      }
    >
      <DataTable<DayBookRow>
        rows={data}
        getRowId={(r) => `${r.type}-${r.id}`}
        emptyState={
          <EmptyState
            icon={BookOpen}
            title={t("reports:dayBook.emptyTitle")}
            description={t("reports:dayBook.emptyDescription")}
          />
        }
        columns={[
          {
            key: "date",
            header: t("common:date"),
            render: (r) => formatDateLabel(r.date),
          },
          {
            key: "type",
            header: t("reports:dayBook.type"),
            render: (r) => <span className={r.type === "sale" ? "text-success-600" : "text-danger-600"}>{typeLabel(r)}</span>,
          },
          {
            key: "ref",
            header: t("reports:dayBook.refNumber"),
            render: (r) => r.refNumber,
          },
          {
            key: "party",
            header: t("reports:dayBook.party"),
            render: (r) => r.partyName ?? "—",
          },
          {
            key: "total",
            header: t("common:total"),
            align: "end",
            render: (r) => formatMoney(r.total),
          },
          {
            key: "status",
            header: t("reports:dayBook.status"),
            render: (r) => r.paymentStatus,
          },
        ]}
      />
    </ReportShell>
  );
}
