import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DataTable, MetricCard, Select } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { CashFlowRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function CashFlowScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const [accountId, setAccountId] = React.useState<string | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts(),
  });

  const activeAccountId = accountId ?? accounts.find((a) => a.type === "cash")?.id ?? accounts[0]?.id;

  const { data } = useQuery({
    queryKey: ["reports", "cash-flow", activeAccountId, range.start, range.end],
    queryFn: () => window.api.getCashFlowReport(activeAccountId!, range.start, range.end),
    enabled: !!activeAccountId,
  });

  return (
    <ReportShell
      title={t("reports:cashFlow.title")}
      range={range}
      onRangeChange={setRange}
      summary={
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard label={t("reports:cashFlow.openingBalance")} value={formatMoney(data?.openingBalance ?? 0)} />
          <MetricCard label={t("reports:cashFlow.totalIn")} value={formatMoney(data?.totalIn ?? 0)} tone="positive" />
          <MetricCard label={t("reports:cashFlow.totalOut")} value={formatMoney(data?.totalOut ?? 0)} tone="negative" />
        </div>
      }
      onExport={() =>
        data &&
        exportToCsv(
          "cash-flow.csv",
          [
            { header: t("common:date"), get: (r: CashFlowRow) => formatDateLabel(r.date) },
            { header: t("reports:cashFlow.reason"), get: (r: CashFlowRow) => r.reason },
            { header: t("reports:cashFlow.cashIn"), get: (r: CashFlowRow) => (r.amountDelta > 0 ? formatMoney(r.amountDelta) : "") },
            { header: t("reports:cashFlow.cashOut"), get: (r: CashFlowRow) => (r.amountDelta < 0 ? formatMoney(-r.amountDelta) : "") },
            { header: t("reports:cashFlow.balance"), get: (r: CashFlowRow) => formatMoney(r.runningBalance) },
          ],
          data.rows,
        )
      }
    >
      <div className="max-w-xs print:hidden">
        <Select
          label={t("reports:cashFlow.account")}
          value={activeAccountId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
      </div>

      <DataTable<CashFlowRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
          { key: "reason", header: t("reports:cashFlow.reason"), render: (r) => r.reason },
          {
            key: "in",
            header: t("reports:cashFlow.cashIn"),
            align: "end",
            render: (r) => (r.amountDelta > 0 ? formatMoney(r.amountDelta) : "—"),
          },
          {
            key: "out",
            header: t("reports:cashFlow.cashOut"),
            align: "end",
            render: (r) => (r.amountDelta < 0 ? formatMoney(-r.amountDelta) : "—"),
          },
          { key: "balance", header: t("reports:cashFlow.balance"), align: "end", render: (r) => formatMoney(r.runningBalance) },
        ]}
      />
    </ReportShell>
  );
}
