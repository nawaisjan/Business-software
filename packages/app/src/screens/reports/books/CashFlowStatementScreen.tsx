import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { reportColumns } from "@business-suite/core/client";
import type { BooksLinesQuery, CashFlowCategory, CashFlowStatement } from "@business-suite/core";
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
  type StatementBlock,
} from "./BooksReportParts";
import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";

/** Where cash came from and went (cash flow statement, direct method) for any period, from the books. */
export function CashFlowStatementScreen() {
  const { t } = useTranslation("books");
  const fyMonth = useFinancialYearStartMonth();
  const label = usePeriodLabel();
  const [period, setPeriod] = React.useState(() => initialPeriod(fyMonth, "single"));
  const columns = reportColumns(period.range, period.columns, fyMonth);
  const query = useQuery({
    queryKey: ["books-cf", columns],
    queryFn: () => window.api.getCashFlowStatement(columns.map(toPeriod)),
  });
  const [drill, setDrill] = React.useState<{
    title: string;
    query: BooksLinesQuery;
  } | null>(null);
  const labels = columns.map(label);
  const compare = period.columns === "previous" || period.columns === "lastYear";
  const blocks = (cf: CashFlowStatement): StatementBlock[] => [
    {
      kind: "result",
      key: "opening",
      title: t("cf.opening"),
      amounts: cf.opening,
    },
    {
      kind: "section",
      key: "moves",
      title: t("cf.moves"),
      hint: t("cf.movesHint"),
      sign: "",
      rows: cf.categories.map((c) => ({
        key: c.key,
        name: t(`cf.categories.${c.key}`),
        amounts: c.amounts,
      })),
      totals: cf.closing.map((v, i) => v - cf.opening[i]!),
    },
    {
      kind: "result",
      key: "closing",
      title: t("cf.closing"),
      hint: t("cf.closingHint"),
      amounts: cf.closing,
      strong: true,
    },
  ];

  return (
    <ReportShell
      title={t("cf.title")}
      query={query}
      skeleton={{ cards: 0, columns: columns.length + 1 }}
      filters={<PeriodControls value={period} onChange={setPeriod} />}
      onExport={(format) => {
        if (!query.data) return;
        const { cols, rows } = statementExport(blocks(query.data), labels, t("export.section"), t("export.line"));
        downloadTable("where-cash-came-from-and-went", cols, rows, format);
      }}
    >
      {query.data && (
        <StatementTable
          caption={t("cf.title")}
          columns={labels}
          compare={compare}
          blocks={blocks(query.data)}
          onOpen={{
            can: () => true,
            open: (row, _block, i) =>
              setDrill({
                title: `${row.name} · ${labels[i]}`,
                query: {
                  cashCategory: row.key as CashFlowCategory,
                  ...toPeriod(columns[i]!),
                },
              }),
          }}
        />
      )}
      <BooksLinesDrawer
        open={!!drill}
        title={drill?.title ?? ""}
        query={drill?.query ?? null}
        sign={1}
        onClose={() => setDrill(null)}
      />
    </ReportShell>
  );
}
