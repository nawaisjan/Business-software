import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, AlertTriangle, GitCompare } from "lucide-react";
import { formatMoney } from "@business-suite/types";
import { financialYearStart } from "@business-suite/core/client";
import type { BalanceSheet, BooksLinesQuery } from "@business-suite/core";
import { ReportShell } from "../../../components/ReportShell";
import { AsOfDate, ChoiceFilter } from "../../../components/ListToolbar";
import { formatDateLabel } from "../../../lib/date-range";
import { downloadTable } from "../../../lib/spreadsheet";
import { BooksLinesDrawer, StatementTable, statementExport, type StatementBlock } from "./BooksReportParts";
import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";

type Compare = "none" | "lastMonthEnd" | "lastYear";

const startOfDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const endOfDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;
};
function compareDay(day: number, mode: Exclude<Compare, "none">): number {
  const d = new Date(day);
  return mode === "lastYear"
    ? new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()).getTime()
    : new Date(d.getFullYear(), d.getMonth(), 0).getTime();
}

/** What you own and owe (Balance Sheet) at the end of a day, from the books; optionally next to an earlier day. */
export function BalanceSheetScreen() {
  const { t } = useTranslation(["books", "common"]);
  const fyMonth = useFinancialYearStartMonth();
  const [day, setDay] = React.useState(() => startOfDay(Date.now()));
  const [compare, setCompare] = React.useState<Compare>("none");
  const days = compare === "none" ? [day] : [day, compareDay(day, compare)];
  const columns = days.map((d) => ({
    asOf: endOfDay(d),
    yearStart: financialYearStart(d, fyMonth),
  }));
  const query = useQuery({
    queryKey: ["books-bs", columns],
    queryFn: () => window.api.getBalanceSheet(columns),
  });
  const [drill, setDrill] = React.useState<{
    title: string;
    query: BooksLinesQuery;
    sign: 1 | -1;
  } | null>(null);
  const labels = days.map((d) => formatDateLabel(d));
  const rowName = (key: string, name: string) => (key === "earlierProfit" || key === "yearProfit" ? t(`bs.${key}`) : name);
  const blocks = (bs: BalanceSheet): StatementBlock[] => [
    {
      kind: "section",
      key: "own",
      title: t("bs.own"),
      hint: t("bs.ownHint"),
      sign: "",
      ...bs.own,
    },
    {
      kind: "section",
      key: "owe",
      title: t("bs.owe"),
      hint: t("bs.oweHint"),
      sign: "",
      goodWhenUp: false,
      ...bs.owe,
    },
    {
      kind: "section",
      key: "owner",
      title: t("bs.owner"),
      hint: t("bs.ownerHint"),
      sign: "",
      ...bs.owner,
      rows: bs.owner.rows.map((r) => ({ ...r, name: rowName(r.key, r.name) })),
    },
    {
      kind: "result",
      key: "oweAndOwner",
      title: t("bs.oweAndOwner"),
      amounts: bs.owe.totals.map((v, i) => v + bs.owner.totals[i]!),
      strong: true,
    },
  ];
  const balanced = query.data?.difference.every((d) => d === 0);

  return (
    <ReportShell
      title={t("bs.title")}
      query={query}
      skeleton={{ cards: 0, columns: days.length + 1 }}
      filters={
        <>
          <AsOfDate label={t("bs.asOf")} value={day} max={Date.now()} onChange={setDay} />
          <ChoiceFilter
            label={t("bs.compare")}
            icon={GitCompare}
            active={compare !== "none"}
            value={compare}
            onChange={setCompare}
            options={(["none", "lastMonthEnd", "lastYear"] as const).map((c) => ({
              value: c,
              label: t(`bs.compareOptions.${c}`),
            }))}
          />
        </>
      }
      onExport={(format) => {
        if (!query.data) return;
        const { cols, rows } = statementExport(blocks(query.data), labels, t("export.section"), t("export.line"));
        downloadTable("what-you-own-and-owe", cols, rows, format);
      }}
      summary={
        query.data && (
          <p
            role="status"
            className={
              balanced
                ? "flex items-center gap-2 text-body text-success-600"
                : "flex items-center gap-2 text-body text-danger-600"
            }
          >
            {balanced ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            )}
            {balanced
              ? t("bs.balanced", {
                  own: formatMoney(query.data.own.totals[0]!),
                })
              : t("bs.notBalanced", {
                  amount: formatMoney(Math.abs(query.data.difference.find((d) => d !== 0)!)),
                })}
          </p>
        )
      }
    >
      {query.data && (
        <StatementTable
          caption={t("bs.title")}
          columns={labels}
          compare={days.length === 2}
          blocks={blocks(query.data)}
          onOpen={{
            can: (row) => !!row.ledgerAccountId,
            open: (row, block, i) =>
              setDrill({
                title: `${row.name} · ${labels[i]}`,
                query: {
                  ledgerAccountIds: [row.ledgerAccountId!],
                  end: columns[i]!.asOf,
                },
                sign: block === "own" ? 1 : -1,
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
