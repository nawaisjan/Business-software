import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FileCheck2 } from "lucide-react";
import { DataTable, EmptyState, SkeletonRows, SummaryStat, SummaryStats } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ChequeWithParty } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { ToggleGroup } from "../components/ToggleGroup";
import { ChequeActions, ChequeStatus } from "../components/ChequeActions";
import { formatDateLabel } from "../lib/date-range";
import { PageHeader } from "../components/PageHeader";

type StatusFilter = "pending" | "bounced" | "cleared" | "all";
type DirectionFilter = "all" | "in" | "out";

/** Cheques as a table: date, party, number and bank, received or given, amount, status, what to do next. */
export function ChequeTable({ cheques, showParty = true }: { cheques: ChequeWithParty[]; showParty?: boolean }) {
  const { t } = useTranslation(["cheques", "common"]);
  const navigate = useNavigate();
  return (
    <DataTable<ChequeWithParty>
      rows={cheques}
      getRowId={(c) => c.id}
      onRowClick={showParty ? (c) => navigate(`/parties?party=${c.partyId}`) : undefined}
      columns={[
        {
          key: "date",
          header: t("cheques:chequeDate"),
          render: (c) => (
            <span className="flex flex-col whitespace-nowrap">
              {formatDateLabel(c.chequeDate)}
              {c.status === "pending" && c.chequeDate > Date.now() && (
                <span className="text-caption text-neutral-500">{t("cheques:postDated")}</span>
              )}
            </span>
          ),
        },
        ...(showParty ? [{ key: "party", header: t("cheques:party"), render: (c: ChequeWithParty) => c.partyName }] : []),
        {
          key: "number",
          header: t("cheques:number"),
          render: (c) => (
            <span className="flex flex-col">
              {c.number}
              <span className="text-caption text-neutral-500">{c.bank}</span>
            </span>
          ),
        },
        {
          key: "direction",
          header: t("cheques:direction"),
          render: (c) => t(c.direction === "in" ? "cheques:received" : "cheques:given"),
        },
        {
          key: "amount",
          header: t("cheques:amount"),
          align: "end",
          render: (c) => <span className="font-medium tabular-nums">{formatMoney(c.amount)}</span>,
        },
        {
          key: "status",
          header: t("cheques:statusLabel"),
          render: (c) => (
            <span className="flex flex-col items-start gap-0.5">
              <ChequeStatus cheque={c} />
              {c.status === "bounced" && c.bounceReason && (
                <span className="text-caption text-neutral-500">{c.bounceReason}</span>
              )}
              {c.status === "cleared" && c.clearedAt && (
                <span className="text-caption text-neutral-500">{formatDateLabel(c.clearedAt)}</span>
              )}
            </span>
          ),
        },
        { key: "actions", header: "", align: "end", render: (c) => <ChequeActions cheque={c} /> },
      ]}
    />
  );
}

/**
 * Every cheque the shop took or gave (plans/research/khata.md). Waiting cheques come first,
 * soonest date first: the ones to take to the bank today read "Due".
 */
export function ChequesScreen() {
  const { t } = useTranslation(["cheques", "common"]);
  const [status, setStatus] = React.useState<StatusFilter>("pending");
  const [direction, setDirection] = React.useState<DirectionFilter>("all");
  const query = useQuery({ queryKey: ["cheques", "all"], queryFn: () => window.api.listCheques() });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("cheques:title")}
        info={t("cheques:subtitle")}
        back={{ to: "/customers", label: t("common:backTo", { page: t("nav:customers") }) }}
      />
      <QueryView query={query} loading={<SkeletonRows rows={6} columns={7} />}>
        {(all) => {
          const waiting = all.filter((c) => c.status === "pending");
          const sum = (list: ChequeWithParty[]) => list.reduce((s, c) => s + c.amount, 0);
          const due = waiting.filter((c) => c.chequeDate <= Date.now());
          const rows = all.filter(
            (c) => (status === "all" || c.status === status) && (direction === "all" || c.direction === direction),
          );
          return (
            <>
              <SummaryStats>
                <SummaryStat
                  label={t("cheques:toReceive")}
                  value={formatMoney(sum(waiting.filter((c) => c.direction === "in")))}
                  tone="positive"
                />
                <SummaryStat
                  label={t("cheques:toPay")}
                  value={formatMoney(sum(waiting.filter((c) => c.direction === "out")))}
                  tone="negative"
                />
                <SummaryStat label={t("cheques:dueNow")} value={t("cheques:chequeCount", { count: due.length })} />
              </SummaryStats>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ToggleGroup
                  label={t("cheques:statusLabel")}
                  value={status}
                  onChange={setStatus}
                  options={(["pending", "bounced", "cleared", "all"] as const).map((v) => ({
                    value: v,
                    label: t(`cheques:filter.${v}`),
                  }))}
                />
                <ToggleGroup
                  label={t("cheques:direction")}
                  value={direction}
                  onChange={setDirection}
                  options={[
                    { value: "all", label: t("cheques:filter.allDirections") },
                    { value: "in", label: t("cheques:received") },
                    { value: "out", label: t("cheques:given") },
                  ]}
                />
              </div>
              {all.length === 0 ? (
                <EmptyState icon={FileCheck2} title={t("cheques:emptyTitle")} description={t("cheques:emptyDescription")} />
              ) : rows.length === 0 ? (
                <EmptyState
                  compact
                  icon={FileCheck2}
                  title={t("cheques:noMatchTitle")}
                  description={t("cheques:noMatchDescription")}
                />
              ) : (
                <ChequeTable cheques={rows} />
              )}
            </>
          );
        }}
      </QueryView>
    </div>
  );
}
