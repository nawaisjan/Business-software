import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { reportColumns } from "@business-suite/core/client";
import type { BooksLinesQuery, Period } from "@business-suite/core";
import { ReportShell } from "../../../components/ReportShell";
import { downloadTable } from "../../../lib/spreadsheet";
import {
  BooksLinesDrawer,
  PeriodControls,
  StatementTable,
  initialPeriod,
  statementExport,
  toPeriod,
  usePeriodLabel,
  type PeriodChoice,
  type StatementBlock,
} from "./BooksReportParts";
import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";

/** The period picker's state for a report, starting on this month. */
export function usePeriodChoice(columns: PeriodChoice["columns"] = "single") {
  const fyMonth = useFinancialYearStartMonth();
  return React.useState(() => initialPeriod(fyMonth, columns));
}

/**
 * A report of figures by period (one column, compared, month by month): the shape of Money you
 * made, for a breakdown such as expenses by category or sales by customer. Rows that carry a
 * ledger account open their entries; `drillSign` flips them to read like the row.
 */
export function ColumnsReport<T>({
  title,
  exportName,
  queryKey,
  fetch,
  blocks,
  drillSign,
}: {
  title: string;
  exportName: string;
  queryKey: string;
  fetch: (periods: Period[]) => Promise<T>;
  blocks: (data: T) => StatementBlock[];
  drillSign?: 1 | -1;
}) {
  const { t } = useTranslation("books");
  const fyMonth = useFinancialYearStartMonth();
  const label = usePeriodLabel();
  const [period, setPeriod] = usePeriodChoice("previous");
  const columns = reportColumns(period.range, period.columns, fyMonth);
  const query = useQuery({
    queryKey: [queryKey, columns],
    queryFn: () => fetch(columns.map(toPeriod)),
  });
  const [drill, setDrill] = React.useState<{
    title: string;
    query: BooksLinesQuery;
  } | null>(null);
  const labels = columns.map(label);
  const compare = period.columns === "previous" || period.columns === "lastYear";

  return (
    <ReportShell
      title={title}
      query={query}
      skeleton={{ cards: 0, columns: columns.length + 1 }}
      filters={<PeriodControls value={period} onChange={setPeriod} />}
      onExport={(format) => {
        if (!query.data) return;
        const { cols, rows } = statementExport(blocks(query.data), labels, t("export.section"), t("export.line"));
        downloadTable(exportName, cols, rows, format);
      }}
    >
      {query.data && (
        <StatementTable
          caption={title}
          columns={labels}
          compare={compare}
          blocks={blocks(query.data)}
          onOpen={
            drillSign && {
              can: (row) => !!row.ledgerAccountId,
              open: (row, _block, i) =>
                setDrill({
                  title: `${row.name} · ${labels[i]}`,
                  query: {
                    ledgerAccountIds: [row.ledgerAccountId!],
                    ...toPeriod(columns[i]!),
                  },
                }),
            }
          }
        />
      )}
      <BooksLinesDrawer
        open={!!drill}
        title={drill?.title ?? ""}
        query={drill?.query ?? null}
        sign={drillSign ?? 1}
        onClose={() => setDrill(null)}
      />
    </ReportShell>
  );
}
