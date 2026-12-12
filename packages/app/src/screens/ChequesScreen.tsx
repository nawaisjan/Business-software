import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FileCheck2 } from "lucide-react";
import {
  Button,
  DataTable,
  EmptyState,
  SkeletonRows,
  SummaryStat,
  SummaryStats,
  type DataTableSelection,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ChequeWithParty } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { ToggleGroup } from "../components/ToggleGroup";
import { BounceChequeModal, ChequeActions, ChequeStatus, ClearChequeModal } from "../components/ChequeActions";
import { useCan } from "../lib/use-can";
import { formatDateLabel } from "../lib/date-range";
import { PageHeader } from "../components/PageHeader";

type StatusFilter = "pending" | "bounced" | "cleared" | "all";
type DirectionFilter = "all" | "in" | "out";

/** Cheques as a table: date, party, number and bank, received or given, amount, status, what to do next. */
export function ChequeTable({
  cheques,
  showParty = true,
  selection,
}: {
  cheques: ChequeWithParty[];
  showParty?: boolean;
  selection?: DataTableSelection;
}) {
  const { t } = useTranslation(["cheques", "common"]);
  const navigate = useNavigate();
  return (
    <DataTable<ChequeWithParty>
      rows={cheques}
      getRowId={(c) => c.id}
      selection={selection}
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
  // Tick cheques → Mark cleared / Mark bounced for all of them (one deposit slip, one bank return).
  const canManage = useCan("accounts.manage");
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = React.useState<{ kind: "clear" | "bounce"; cheques: ChequeWithParty[] } | null>(null);
  const close = () => setDialog(null);

  function selectionFor(rows: ChequeWithParty[]): DataTableSelection {
    const ticked = rows.filter((c) => selected.has(c.id));
    const toClear = ticked.filter((c) => c.status === "pending");
    const toBounce = ticked.filter((c) => c.status === "pending" || c.status === "cleared");
    return {
      selected,
      onChange: setSelected,
      bar: (
        <>
          <span className="font-medium">
            {t("cheques:selected", { count: ticked.length, amount: formatMoney(ticked.reduce((s, c) => s + c.amount, 0)) })}
          </span>
          <span className="ms-auto flex flex-wrap gap-2">
            <Button size="sm" disabled={toClear.length === 0} onClick={() => setDialog({ kind: "clear", cheques: toClear })}>
              {t("cheques:markCleared")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={toBounce.length === 0}
              onClick={() => setDialog({ kind: "bounce", cheques: toBounce })}
            >
              {t("cheques:markBounced")}
            </Button>
          </span>
        </>
      ),
      selectPageLabel: t("cheques:selectAll"),
      selectRowLabel: t("cheques:selectRow"),
      clearLabel: t("cheques:clearSelection"),
    };
  }
  const done = () => {
    close();
    setSelected(new Set());
  };

  return (
    <div className="flex flex-col gap-6">
      <ClearChequeModal cheques={dialog?.kind === "clear" ? dialog.cheques : []} onClose={close} onDone={done} />
      <BounceChequeModal cheques={dialog?.kind === "bounce" ? dialog.cheques : []} onClose={close} onDone={done} />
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
                <ChequeTable cheques={rows} selection={canManage ? selectionFor(rows) : undefined} />
              )}
            </>
          );
        }}
      </QueryView>
    </div>
  );
}
