import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyStatementRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { getThisMonthRange, formatDateLabel } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";
import { ledgerTypeLabel } from "../../lib/ledger-labels";
import { balanceLine, statementTotals } from "../parties/StatementScreen";

export function PartyStatementScreen() {
  const { t } = useTranslation(["reports", "parties", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const [party, setParty] = React.useState<PickedParty | null>(null);

  const statementQuery = useQuery({
    queryKey: ["reports", "party-statement", party?.id, range.start, range.end],
    queryFn: () => window.api.getPartyStatement(party!.id, range.start, range.end),
    enabled: !!party,
  });
  const { data } = statementQuery;
  const totals = statementTotals(data?.rows ?? []);
  const gave = (r: PartyStatementRow) => Math.max(0, r.amountDelta);
  const got = (r: PartyStatementRow) => Math.max(0, -r.amountDelta);
  const moneyOrBlank = (v: number) => (v ? formatMoney(v) : "");

  return (
    <ReportShell
      title={t("reports:partyStatement.title")}
      range={range}
      onRangeChange={setRange}
      // With no party picked there's nothing to load; the "Pick a party" empty state shows instead.
      query={party ? statementQuery : undefined}
      skeleton={{ cards: 2, columns: 4 }}
      filters={
        <div className="w-72 max-md:w-52">
          <PartyPicker
            label={t("reports:partyStatement.partyLabel")}
            hideLabel
            noneLabel={t("reports:partyStatement.selectParty")}
            value={party}
            onChange={setParty}
          />
        </div>
      }
      summary={
        party && (
          <StatCard className="sm:grid-cols-2">
            <Stat label={t("reports:partyStatement.openingBalance")} value={formatMoney(data?.openingBalance ?? 0)} />
            <Stat
              label={t("reports:partyStatement.closingBalance")}
              value={formatMoney(Math.abs(data?.closingBalance ?? 0))}
              tone={(data?.closingBalance ?? 0) >= 0 ? "positive" : "negative"}
            />
          </StatCard>
        )
      }
      onExport={(format) =>
        data &&
        downloadTable(
          "party-statement",
          [
            {
              header: t("common:date"),
              get: (r: PartyStatementRow) => formatDateLabel(r.date),
            },
            {
              header: t("reports:partyStatement.type"),
              get: (r: PartyStatementRow) => ledgerTypeLabel(t, r),
            },
            { header: t("parties:youGave"), get: (r: PartyStatementRow) => csvMoney(gave(r)) },
            { header: t("parties:youGot"), get: (r: PartyStatementRow) => csvMoney(got(r)) },
            {
              header: t("reports:partyStatement.balance"),
              get: (r: PartyStatementRow) => csvMoney(r.runningBalance),
            },
          ],
          data.rows,
          format,
        )
      }
    >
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
          emptyState={
            <EmptyState
              icon={Users}
              title={t("reports:partyStatement.noEntriesTitle")}
              description={t("reports:partyStatement.noEntriesDescription")}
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
              header: t("reports:partyStatement.type"),
              render: (r) => ledgerTypeLabel(t, r),
            },
            { key: "gave", header: t("parties:youGave"), align: "end", render: (r) => moneyOrBlank(gave(r)) },
            { key: "got", header: t("parties:youGot"), align: "end", render: (r) => moneyOrBlank(got(r)) },
            {
              key: "balance",
              header: t("reports:partyStatement.balance"),
              align: "end",
              render: (r) => balanceLine(t, r.runningBalance),
            },
          ]}
          totals={{
            label: t("common:total"),
            values: {
              gave: formatMoney(totals.gave),
              got: formatMoney(totals.got),
              balance: balanceLine(t, data?.closingBalance ?? 0),
            },
          }}
        />
      )}
    </ReportShell>
  );
}
