import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { DataTable, MetricCard, Select } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { CashFlowRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function CashFlowScreen() {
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
      title="Cash Flow"
      range={range}
      onRangeChange={setRange}
      summary={
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard label="Opening Balance" value={formatMoney(data?.openingBalance ?? 0)} />
          <MetricCard label="Total In" value={formatMoney(data?.totalIn ?? 0)} tone="positive" />
          <MetricCard label="Total Out" value={formatMoney(data?.totalOut ?? 0)} tone="negative" />
        </div>
      }
      onExport={() =>
        data &&
        exportToCsv(
          "cash-flow.csv",
          [
            { header: "Date", get: (r: CashFlowRow) => formatDateLabel(r.date) },
            { header: "Reason", get: (r: CashFlowRow) => r.reason },
            { header: "Cash In", get: (r: CashFlowRow) => (r.amountDelta > 0 ? formatMoney(r.amountDelta) : "") },
            { header: "Cash Out", get: (r: CashFlowRow) => (r.amountDelta < 0 ? formatMoney(-r.amountDelta) : "") },
            { header: "Balance", get: (r: CashFlowRow) => formatMoney(r.runningBalance) },
          ],
          data.rows,
        )
      }
    >
      <div className="max-w-xs print:hidden">
        <Select
          label="Account"
          value={activeAccountId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
      </div>

      <DataTable<CashFlowRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "date", header: "Date", render: (r) => formatDateLabel(r.date) },
          { key: "reason", header: "Reason", render: (r) => r.reason },
          {
            key: "in",
            header: "Cash In",
            align: "end",
            render: (r) => (r.amountDelta > 0 ? formatMoney(r.amountDelta) : "—"),
          },
          {
            key: "out",
            header: "Cash Out",
            align: "end",
            render: (r) => (r.amountDelta < 0 ? formatMoney(-r.amountDelta) : "—"),
          },
          { key: "balance", header: "Balance", align: "end", render: (r) => formatMoney(r.runningBalance) },
        ]}
      />
    </ReportShell>
  );
}
