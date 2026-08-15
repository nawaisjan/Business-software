import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { DataTable, MetricCard, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyStatementRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";

export function PartyStatementScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const [party, setParty] = React.useState<PickedParty | null>(null);

  const { data } = useQuery({
    queryKey: ["reports", "party-statement", party?.id, range.start, range.end],
    queryFn: () => window.api.getPartyStatement(party!.id, range.start, range.end),
    enabled: !!party,
  });

  return (
    <ReportShell
      title={t("reports:partyStatement.title")}
      range={range}
      onRangeChange={setRange}
      summary={
        party && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MetricCard label={t("reports:partyStatement.openingBalance")} value={formatMoney(data?.openingBalance ?? 0)} />
            <MetricCard
              label={t("reports:partyStatement.closingBalance")}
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
            { header: t("common:date"), get: (r: PartyStatementRow) => formatDateLabel(r.date) },
            { header: t("reports:partyStatement.type"), get: (r: PartyStatementRow) => r.refType ?? "—" },
            { header: t("reports:partyStatement.amount"), get: (r: PartyStatementRow) => formatMoney(r.amountDelta) },
            { header: t("reports:partyStatement.balance"), get: (r: PartyStatementRow) => formatMoney(r.runningBalance) },
          ],
          data.rows,
        )
      }
    >
      <div className="max-w-sm print:hidden">
        <PartyPicker
          label={t("reports:partyStatement.partyLabel")}
          noneLabel={t("reports:partyStatement.selectParty")}
          value={party}
          onChange={setParty}
        />
      </div>

      {!party ? (
        <EmptyState
          icon={Users}
          title={t("reports:partyStatement.emptyTitle")}
          description={t("reports:partyStatement.emptyDescription")}
        />
      ) : (
        <DataTable<PartyStatementRow>
          rows={data?.rows ?? []}
          getRowId={(r) => r.id}
          columns={[
            { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
            { key: "type", header: t("reports:partyStatement.type"), render: (r) => r.refType ?? "—" },
            {
              key: "amount",
              header: t("reports:partyStatement.amount"),
              align: "end",
              render: (r) => (
                <span className={r.amountDelta >= 0 ? "text-success-600" : "text-danger-600"}>
                  {formatMoney(Math.abs(r.amountDelta))}
                </span>
              ),
            },
            {
              key: "balance",
              header: t("reports:partyStatement.balance"),
              align: "end",
              render: (r) => formatMoney(Math.abs(r.runningBalance)),
            },
          ]}
        />
      )}
    </ReportShell>
  );
}
