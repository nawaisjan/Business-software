import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { TrendingUp } from "lucide-react";
import { DataTable, EmptyState, cn, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ProfitBillRow, ProfitItemRow, ProfitPartyRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { ToggleGroup } from "../../components/ToggleGroup";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";
import { BranchFilter, useBranchView } from "../../components/BranchFilter";

type View = "items" | "bills" | "customers";

/** Profit as a share of sales, e.g. "32.5%" ("—" with no sales). */
function marginLabel(profit: number, sales: number): string {
  return sales > 0 ? `${((profit / sales) * 100).toFixed(1)}%` : "—";
}

const tone = (amount: number): "negative" | "neutral" => (amount < 0 ? "negative" : "neutral");

/**
 * Profit for a period (plans/research/insights.md): sales after bill discount and before
 * tax, cost of the goods sold, gross profit, expenses, net profit; item-wise and bill-wise.
 */
export function ProfitScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const [view, setView] = React.useState<View>("items");
  const { branchId } = useBranchView();
  const query = useQuery({
    queryKey: ["reports", "profit", range.start, range.end, branchId],
    queryFn: () => window.api.getProfitReport(range.start, range.end, branchId),
  });
  const customerName = (r: ProfitPartyRow) => r.name ?? t("reports:profit.walkIns");
  const { data } = query;
  const s = data?.summary;
  const profitCell = (r: { profit: number; sales: number }) => (
    <span className={cn("tabular-nums", r.profit < 0 && "text-danger-600")}>
      {formatMoney(r.profit)} <span className="text-caption text-neutral-500">{marginLabel(r.profit, r.sales)}</span>
    </span>
  );

  return (
    <ReportShell
      title={t("reports:profit.title")}
      range={range}
      onRangeChange={setRange}
      query={query}
      skeleton={{ cards: 4, columns: 5 }}
      summary={
        s && (
          <div className="flex flex-col gap-3">
            <StatCard className="sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={t("reports:profit.netSales")} value={formatMoney(s.netSales)} />
              <Stat label={t("reports:profit.cost")} value={formatMoney(s.cost)} />
              <Stat
                label={t("reports:profit.grossProfit", {
                  margin: marginLabel(s.grossProfit, s.netSales),
                })}
                value={formatMoney(s.grossProfit)}
                tone={tone(s.grossProfit)}
              />
              <Stat
                label={t("reports:profit.netProfit", {
                  expenses: formatMoney(s.expenses),
                })}
                value={formatMoney(s.netProfit)}
                tone={s.netProfit < 0 ? "negative" : "neutral"}
              />
            </StatCard>
            <p className="text-caption text-neutral-500">
              {t("reports:profit.basis", { returns: formatMoney(s.returns) })}
              {s.estimatedUnits > 0 && (
                <span className="text-warning-700"> {t("reports:profit.estimated", { count: s.estimatedUnits })}</span>
              )}
            </p>
          </div>
        )
      }
      toolbar={
        <>
          <BranchFilter />
          <ToggleGroup
            className="flex gap-2 print:hidden"
            label={t("reports:profit.viewLabel")}
            value={view}
            onChange={setView}
            options={(["items", "bills", "customers"] as const).map((v) => ({
              value: v,
              label: t(`reports:profit.view.${v}`),
            }))}
          />
        </>
      }
      onExport={(format) =>
        data &&
        (view === "customers"
          ? downloadTable(
              "profit-by-customer",
              [
                { header: t("reports:profit.customer"), get: customerName },
                { header: t("reports:profit.bills"), get: (r: ProfitPartyRow) => r.bills },
                { header: t("reports:profit.sales"), get: (r: ProfitPartyRow) => csvMoney(r.sales) },
                { header: t("reports:profit.costCol"), get: (r: ProfitPartyRow) => csvMoney(r.cost) },
                { header: t("reports:profit.profit"), get: (r: ProfitPartyRow) => csvMoney(r.profit) },
                { header: t("reports:profit.margin"), get: (r: ProfitPartyRow) => marginLabel(r.profit, r.sales) },
              ],
              data.customers,
              format,
            )
          : view === "items"
            ? downloadTable(
                "profit-by-item",
                [
                  {
                    header: t("reports:profit.item"),
                    get: (r: ProfitItemRow) => r.name,
                  },
                  {
                    header: t("reports:profit.units"),
                    get: (r: ProfitItemRow) => r.units,
                  },
                  {
                    header: t("reports:profit.sales"),
                    get: (r: ProfitItemRow) => csvMoney(r.sales),
                  },
                  {
                    header: t("reports:profit.costCol"),
                    get: (r: ProfitItemRow) => csvMoney(r.cost),
                  },
                  {
                    header: t("reports:profit.profit"),
                    get: (r: ProfitItemRow) => csvMoney(r.profit),
                  },
                  {
                    header: t("reports:profit.margin"),
                    get: (r: ProfitItemRow) => marginLabel(r.profit, r.sales),
                  },
                ],
                data.items,
                format,
              )
            : downloadTable(
                "profit-by-bill",
                [
                  {
                    header: t("common:date"),
                    get: (r: ProfitBillRow) => formatDateLabel(r.date),
                  },
                  {
                    header: t("reports:profit.bill"),
                    get: (r: ProfitBillRow) => r.invoiceNumber,
                  },
                  {
                    header: t("reports:profit.customer"),
                    get: (r: ProfitBillRow) => r.partyName ?? "",
                  },
                  {
                    header: t("reports:profit.sales"),
                    get: (r: ProfitBillRow) => csvMoney(r.sales),
                  },
                  {
                    header: t("reports:profit.costCol"),
                    get: (r: ProfitBillRow) => csvMoney(r.cost),
                  },
                  {
                    header: t("reports:profit.profit"),
                    get: (r: ProfitBillRow) => csvMoney(r.profit),
                  },
                ],
                data.bills,
                format,
              ))
      }
    >
      {view === "customers" ? (
        <DataTable<ProfitPartyRow>
          rows={data?.customers ?? []}
          getRowId={(r) => r.partyId ?? "walk-in"}
          emptyState={
            <EmptyState
              icon={TrendingUp}
              title={t("reports:profit.emptyTitle")}
              description={t("reports:profit.emptyDescription")}
            />
          }
          columns={[
            {
              key: "customer",
              mobile: "title",
              header: t("reports:profit.customer"),
              render: (r) => <span className={cn(!r.partyId && "text-neutral-600")}>{customerName(r)}</span>,
            },
            { key: "bills", mobile: "hidden", header: t("reports:profit.bills"), align: "end", render: (r) => r.bills },
            { key: "sales", header: t("reports:profit.sales"), align: "end", render: (r) => formatMoney(r.sales) },
            {
              key: "cost",
              mobile: "hidden",
              header: t("reports:profit.costCol"),
              align: "end",
              render: (r) => formatMoney(r.cost),
            },
            { key: "profit", mobile: "value", header: t("reports:profit.profit"), align: "end", render: profitCell },
          ]}
        />
      ) : view === "items" ? (
        <DataTable<ProfitItemRow>
          rows={data?.items ?? []}
          getRowId={(r) => r.itemId}
          emptyState={
            <EmptyState
              icon={TrendingUp}
              title={t("reports:profit.emptyTitle")}
              description={t("reports:profit.emptyDescription")}
            />
          }
          columns={[
            {
              key: "name",
              header: t("reports:profit.item"),
              render: (r) => r.name,
            },
            {
              key: "units",
              header: t("reports:profit.units"),
              align: "end",
              render: (r) => r.units,
            },
            {
              key: "sales",
              header: t("reports:profit.sales"),
              align: "end",
              render: (r) => formatMoney(r.sales),
            },
            {
              key: "cost",
              header: t("reports:profit.costCol"),
              align: "end",
              render: (r) => formatMoney(r.cost),
            },
            {
              key: "profit",
              header: t("reports:profit.profit"),
              align: "end",
              render: profitCell,
            },
          ]}
        />
      ) : (
        <DataTable<ProfitBillRow>
          rows={data?.bills ?? []}
          getRowId={(r) => r.saleId}
          emptyState={
            <EmptyState
              icon={TrendingUp}
              title={t("reports:profit.emptyTitle")}
              description={t("reports:profit.emptyDescription")}
            />
          }
          columns={[
            {
              key: "date",
              header: t("common:date"),
              render: (r) => formatDateLabel(r.date),
            },
            {
              key: "bill",
              header: t("reports:profit.bill"),
              render: (r) => (
                <span className="flex flex-col">
                  {r.invoiceNumber}
                  {r.hasReturns && <span className="text-caption text-neutral-500">{t("reports:profit.partlyReturned")}</span>}
                </span>
              ),
            },
            {
              key: "customer",
              header: t("reports:profit.customer"),
              render: (r) => r.partyName ?? t("common:walkInCustomer"),
            },
            {
              key: "sales",
              header: t("reports:profit.sales"),
              align: "end",
              render: (r) => formatMoney(r.sales),
            },
            {
              key: "cost",
              header: t("reports:profit.costCol"),
              align: "end",
              render: (r) => formatMoney(r.cost),
            },
            {
              key: "profit",
              header: t("reports:profit.profit"),
              align: "end",
              render: profitCell,
            },
          ]}
        />
      )}
    </ReportShell>
  );
}
