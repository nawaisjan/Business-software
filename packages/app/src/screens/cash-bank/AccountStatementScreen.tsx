import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { Landmark, Wallet } from "lucide-react";
import { DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { AccountStatementRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { ChoiceFilter } from "../../components/ListToolbar";
import { entryReason, useEntrySource } from "./entry-source";
import { getThisMonthRange, formatDateTimeLabel } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";

/**
 * One cash, bank or wallet account over a period (plans/research/cash-bank.md): the balance
 * before it, every entry with the balance after it, the balance at the end. A row opens what it
 * came from: the sale or purchase bill, the party's khata, Expenses or Shift. Opened from an
 * account card (/cash-bank/:accountId) or from Reports → Cash book (starts on cash in hand).
 */
export function AccountStatementScreen() {
  const { t } = useTranslation(["cashBank", "common"]);
  const { accountId: routeId } = useParams();
  const navigate = useNavigate();
  // From Reports there's no account in the address (an accountant may not open Cash & Bank): switch in place.
  const [pickedId, setPickedId] = React.useState<string | null>(null);
  const accountId = routeId ?? pickedId;
  const [range, setRange] = React.useState(getThisMonthRange);
  const source = useEntrySource();

  // Closed accounts too: their history can still be read.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "with-closed"],
    queryFn: () => window.api.listAccounts({ includeClosed: true }),
  });
  const accounts = accountsQuery.data ?? [];
  const account = accounts.find((a) => a.id === accountId) ?? (accountId ? undefined : accounts.find((a) => a.type === "cash"));

  const statementQuery = useQuery({
    queryKey: ["accounts", "statement", account?.id, range.start, range.end],
    queryFn: () => window.api.getAccountStatement(account!.id, range.start, range.end),
    enabled: !!account,
  });
  const data = statementQuery.data;

  const reason = (r: AccountStatementRow) => entryReason(t, r);
  const details = (r: AccountStatementRow) =>
    [r.reversal ? t("cashBank:statement.undone") : null, reason(r), r.source?.label].filter(Boolean).join(" · ");

  return (
    <>
      <ReportShell
        title={account?.name ?? t("cashBank:statement.title")}
        // Back to the tab the account is on.
        back={
          routeId
            ? { to: account && account.type !== "cash" ? "/cash-bank/bank" : "/cash-bank", label: t("cashBank:title") }
            : undefined
        }
        range={range}
        onRangeChange={setRange}
        // Until the account is known, the accounts list is what's loading (or what failed).
        query={account ? statementQuery : accountsQuery.data ? undefined : accountsQuery}
        skeleton={{ cards: 4, columns: 5 }}
        filters={
          <ChoiceFilter
            label={t("cashBank:statement.account")}
            icon={Wallet}
            value={account?.id ?? ""}
            onChange={(id) => (routeId ? navigate(`/cash-bank/${id}`, { replace: true }) : setPickedId(id))}
            options={accounts.map((a) => ({
              value: a.id,
              label: a.archivedAt != null ? t("cashBank:statement.closedName", { name: a.name }) : a.name,
            }))}
          />
        }
        summary={
          <StatCard className="sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={t("cashBank:statement.opening")} value={formatMoney(data?.openingBalance ?? 0)} />
            <Stat label={t("cashBank:statement.in")} value={formatMoney(data?.totalIn ?? 0)} />
            <Stat label={t("cashBank:statement.out")} value={formatMoney(data?.totalOut ?? 0)} />
            <Stat label={t("cashBank:statement.closing")} value={formatMoney(data?.closingBalance ?? 0)} />
          </StatCard>
        }
        onExport={(format) =>
          data &&
          account &&
          downloadTable(
            `${account.name}-statement`,
            [
              { header: t("common:date"), get: (r: AccountStatementRow) => formatDateTimeLabel(r.date) },
              { header: t("cashBank:statement.details"), get: details },
              { header: t("cashBank:statement.in"), get: (r) => (r.amountDelta > 0 ? csvMoney(r.amountDelta) : "") },
              { header: t("cashBank:statement.out"), get: (r) => (r.amountDelta < 0 ? csvMoney(-r.amountDelta) : "") },
              { header: t("cashBank:statement.balance"), get: (r) => csvMoney(r.runningBalance) },
            ],
            data.rows,
            format,
          )
        }
      >
        {account === undefined && accountId && accountsQuery.data ? (
          <EmptyState
            icon={Landmark}
            title={t("cashBank:statement.notFound")}
            description={t("cashBank:statement.notFoundHint")}
          />
        ) : (
          <DataTable<AccountStatementRow>
            rows={data?.rows ?? []}
            getRowId={(r) => r.id}
            onRowClick={(r) => source.open(r.source)}
            isRowClickable={(r) => source.canOpen(r.source)}
            emptyState={
              <EmptyState
                icon={Landmark}
                title={t("cashBank:statement.emptyTitle")}
                description={t("cashBank:statement.emptyDescription")}
              />
            }
            columns={[
              {
                key: "date",
                header: t("common:date"),
                render: (r) => <span className="whitespace-nowrap">{formatDateTimeLabel(r.date)}</span>,
              },
              {
                key: "details",
                header: t("cashBank:statement.details"),
                render: (r) => (
                  <span className={r.reversal ? "text-neutral-500" : undefined}>
                    {r.reversal && <span className="me-1 font-medium">{t("cashBank:statement.undone")} ·</span>}
                    {reason(r)}
                    {r.source?.label && <span className="block text-caption text-neutral-500">{r.source.label}</span>}
                  </span>
                ),
              },
              {
                key: "in",
                header: t("cashBank:statement.in"),
                align: "end",
                render: (r) =>
                  r.amountDelta > 0 ? <span className="tabular-nums text-success-700">{formatMoney(r.amountDelta)}</span> : "",
              },
              {
                key: "out",
                header: t("cashBank:statement.out"),
                align: "end",
                render: (r) =>
                  r.amountDelta < 0 ? <span className="tabular-nums text-danger-600">{formatMoney(-r.amountDelta)}</span> : "",
              },
              {
                key: "balance",
                header: t("cashBank:statement.balance"),
                align: "end",
                render: (r) => <span className="tabular-nums">{formatMoney(r.runningBalance)}</span>,
              },
            ]}
            totals={
              data && {
                label: t("cashBank:statement.closing"),
                values: {
                  in: formatMoney(data.totalIn),
                  out: formatMoney(data.totalOut),
                  balance: formatMoney(data.closingBalance),
                },
              }
            }
          />
        )}
      </ReportShell>
      {source.drawers}
    </>
  );
}
