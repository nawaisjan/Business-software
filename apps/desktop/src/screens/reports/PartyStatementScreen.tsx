import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { DataTable, MetricCard, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyStatementRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function PartyStatementScreen() {
  const [range, setRange] = React.useState(getThisMonthRange);
  const [party, setParty] = React.useState<PickedParty | null>(null);

  const { data } = useQuery({
    queryKey: ["reports", "party-statement", party?.id, range.start, range.end],
    queryFn: () => window.api.getPartyStatement(party!.id, range.start, range.end),
    enabled: !!party,
  });

  return (
    <ReportShell
      title="Party Statement"
      range={range}
      onRangeChange={setRange}
      summary={
        party && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MetricCard label="Opening Balance" value={formatMoney(data?.openingBalance ?? 0)} />
            <MetricCard
              label="Closing Balance"
              value={formatMoney(Math.abs(data?.closingBalance ?? 0))}
              tone={(data?.closingBalance ?? 0) >= 0 ? "positive" : "negative"}
            />
          </div>
        )
      }
      onExport={() =>
        data &&
        exportToCsv(
          "party-statement.csv",
          [
            { header: "Date", get: (r: PartyStatementRow) => formatDateLabel(r.date) },
            { header: "Type", get: (r: PartyStatementRow) => r.refType ?? "—" },
            { header: "Amount", get: (r: PartyStatementRow) => formatMoney(r.amountDelta) },
            { header: "Balance", get: (r: PartyStatementRow) => formatMoney(r.runningBalance) },
          ],
          data.rows,
        )
      }
    >
      <div className="max-w-sm print:hidden">
        <PartyPicker label="Party" noneLabel="Select a party..." value={party} onChange={setParty} />
      </div>

      {!party ? (
        <EmptyState icon={Users} title="Pick a party" description="Choose a customer or supplier to see their statement." />
      ) : (
        <DataTable<PartyStatementRow>
          rows={data?.rows ?? []}
          getRowId={(r) => r.id}
          columns={[
            { key: "date", header: "Date", render: (r) => formatDateLabel(r.date) },
            { key: "type", header: "Type", render: (r) => r.refType ?? "—" },
            {
              key: "amount",
              header: "Amount",
              align: "end",
              render: (r) => (
                <span className={r.amountDelta >= 0 ? "text-success-600" : "text-danger-600"}>
                  {formatMoney(Math.abs(r.amountDelta))}
                </span>
              ),
            },
            { key: "balance", header: "Balance", align: "end", render: (r) => formatMoney(Math.abs(r.runningBalance)) },
          ]}
        />
      )}
    </ReportShell>
  );
}
