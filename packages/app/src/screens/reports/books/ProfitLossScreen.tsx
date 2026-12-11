import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { reportColumns } from "@business-suite/core/client";
import type { BooksLinesQuery, ProfitAndLoss } from "@business-suite/core";
import { ReportShell } from "../../../components/ReportShell";
import { BranchFilter, useBranchView } from "../../../components/BranchFilter";
import { downloadTable } from "../../../lib/spreadsheet";
import {
  BooksLinesDrawer,
  Change,
  PeriodControls,
  StatementTable,
  initialPeriod,
  statementExport,
  toPeriod,
  usePeriodLabel,
  type StatementBlock,
} from "./BooksReportParts";
import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";

/** Sections that read as income (the books hold them as minus). */
const INCOME_BLOCKS = new Set(["sales", "otherIncome"]);

/** Money you made (Profit & Loss) from the books, for any period, compared or month by month (plans/research/accounting.md step 5). */
export function ProfitLossScreen() {
  const { t } = useTranslation("books");
  const fyMonth = useFinancialYearStartMonth();
  const label = usePeriodLabel();
  const [period, setPeriod] = React.useState(() => initialPeriod(fyMonth));
  const columns = reportColumns(period.range, period.columns, fyMonth);
  const { branchId } = useBranchView();
  const query = useQuery({
    queryKey: ["books-pl", columns, branchId],
    queryFn: () => window.api.getProfitAndLoss(columns.map(toPeriod), branchId),
  });
  const [drill, setDrill] = React.useState<{
    title: string;
    query: BooksLinesQuery;
    sign: 1 | -1;
  } | null>(null);
  const labels = columns.map(label);
  const compare = period.columns === "previous" || period.columns === "lastYear";
  const blocks = (pl: ProfitAndLoss): StatementBlock[] => [
    {
      kind: "section",
      key: "sales",
      title: t("pl.sales"),
      sign: "",
      ...pl.sales,
    },
    {
      kind: "section",
      key: "cogs",
      title: t("pl.cogs"),
      hint: t("pl.cogsHint"),
      sign: "−",
      goodWhenUp: false,
      ...pl.cogs,
    },
    {
      kind: "result",
      key: "gross",
      title: t("pl.grossProfit"),
      hint: t("pl.grossProfitHint"),
      amounts: pl.grossProfit,
    },
    {
      kind: "section",
      key: "costs",
      title: t("pl.costs"),
      hint: t("pl.costsHint"),
      sign: "−",
      goodWhenUp: false,
      ...pl.costs,
    },
    {
      kind: "section",
      key: "otherIncome",
      title: t("pl.otherIncome"),
      sign: "+",
      ...pl.otherIncome,
    },
    {
      kind: "result",
      key: "profit",
      title: t("pl.profit"),
      hint: t("pl.profitHint"),
      amounts: pl.profit,
      strong: true,
    },
  ];
  const profit = query.data?.profit;
  // Month by month or year by year: the card shows the whole range; otherwise the first column.
  const split = period.columns === "months" || period.columns === "years";
  const headline = profit && (split ? profit.reduce((s, v) => s + v, 0) : profit[0]!);
  const headlineLabel = split ? label(period.range) : labels[0];

  return (
    <ReportShell
      title={t("pl.title")}
      query={query}
      skeleton={{ cards: 1, columns: columns.length + 1 }}
      filters={
        <>
          <PeriodControls value={period} onChange={setPeriod} />
          <BranchFilter />
        </>
      }
      onExport={(format) => {
        if (!query.data) return;
        const { cols, rows } = statementExport(blocks(query.data), labels, t("export.section"), t("export.line"));
        downloadTable("money-you-made", cols, rows, format);
      }}
      summary={
        profit &&
        headline !== undefined && (
          <div className="max-w-md">
            <StatCard>
              <Stat
                size="lg"
                label={t(headline < 0 ? "pl.loss" : "pl.profit") + " · " + headlineLabel}
                value={formatMoney(Math.abs(headline))}
                tone={headline < 0 ? "negative" : "neutral"}
                detail={
                  compare ? (
                    <span className="flex items-center gap-1">
                      <Change now={profit[0]!} before={profit[1]!} />{" "}
                      {t("pl.versus", {
                        period: labels[1],
                        amount: formatMoney(profit[1]!),
                      })}
                    </span>
                  ) : undefined
                }
              />
            </StatCard>
          </div>
        )
      }
    >
      {query.data && (
        <StatementTable
          caption={t("pl.title")}
          columns={labels}
          compare={compare}
          blocks={blocks(query.data)}
          onOpen={{
            can: (row) => !!row.ledgerAccountId,
            open: (row, block, i) =>
              setDrill({
                title: `${row.name} · ${labels[i]}`,
                query: {
                  ledgerAccountIds: [row.ledgerAccountId!],
                  ...toPeriod(columns[i]!),
                  branchId,
                },
                sign: INCOME_BLOCKS.has(block) ? -1 : 1,
              }),
          }}
        />
      )}
      <BooksLinesDrawer
        open={!!drill}
        title={drill?.title ?? ""}
        query={drill?.query ?? null}
        sign={drill?.sign ?? 1}
        onClose={() => setDrill(null)}
      />
    </ReportShell>
  );
}
