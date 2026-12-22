import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import type { TFunction } from "i18next";
import { ArrowRight, FileText } from "lucide-react";
import { Button, ConfirmDialog, DataTable, Drawer, EmptyState, Modal, SkeletonRows, cn } from "@business-suite/ui";
import type { DeleteReasonInput, TransferLine, TransferView } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";
import { invalidateBusinessData } from "../../lib/invalidate";
import { ipcErrorMessage } from "../../lib/errors";
import { useCan } from "../../lib/use-can";
import { useBranchCount } from "../../lib/use-branch-count";
import { useSessionStore } from "../../lib/session-store";
import { PackNote } from "../../lib/line-packs";
import { QueryView } from "../../components/QueryStates";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "../../components/DeleteDialog";
import { QtyInput } from "../returns/return-parts";
import { now } from "@business-suite/types";

/** What a transfer shows as: on the way, partly received, received or cancelled. */
export type TransferState = "in_transit" | "partly" | "received" | "cancelled";

export function transferState(status: TransferView["status"], partlyReceived: boolean): TransferState {
  return status === "in_transit" && partlyReceived ? "partly" : status;
}

const STATE_TONE: Record<TransferState, string> = {
  in_transit: "bg-warning-50 text-warning-800",
  partly: "bg-warning-50 text-warning-800",
  received: "bg-success-50 text-success-700",
  cancelled: "bg-neutral-100 text-neutral-600",
};

export function TransferStatus({ state }: { state: TransferState }) {
  const { t } = useTranslation("transfers");
  return (
    <span className={cn("inline-flex rounded px-1.5 py-0.5 text-caption font-medium", STATE_TONE[state])}>
      {t(`status.${state}`)}
    </span>
  );
}

/** "Karachi · Shop" when there are branches, else just "Shop". */
export function usePlaceLabel() {
  const multiBranch = useBranchCount() > 1;
  return (name: string, branchName: string | null) => (multiBranch && branchName ? `${branchName} · ${name}` : name);
}

type Count = "sent" | "received" | "broken" | "returned" | "lost" | "onTheWay";

/** A right-aligned count column of the lines table. */
function countColumn(t: TFunction, key: Count) {
  return {
    key,
    header: t(`transfers:lines.${key}`),
    align: "end" as const,
    render: (l: TransferLine) => <span className="tabular-nums">{l[key]}</span>,
  };
}

/** May this user act for that branch (branch staff only for their own)? */
function useWorksAt() {
  const userBranch = useSessionStore((s) => s.user?.branchId ?? null);
  return (...branchIds: (string | null)[]) => !userBranch || branchIds.includes(userBranch);
}

/** One transfer in a side drawer: what was sent, what arrived, and the next step. */
export function TransferDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation(["transfers", "common"]);
  const query = useQuery({ queryKey: ["items", "transfers", id], queryFn: () => window.api.getTransfer(id!), enabled: !!id });
  return (
    <Drawer open={!!id} onOpenChange={(open) => !open && onClose()} title={query.data?.number ?? t("transfers:title")}>
      {id && (
        <QueryView query={query} compact loading={<SkeletonRows rows={4} columns={3} />}>
          {(transfer) =>
            transfer ? (
              <TransferDetail transfer={transfer} />
            ) : (
              <EmptyState compact icon={FileText} title={t("transfers:notFound")} description={t("transfers:notFoundHint")} />
            )
          }
        </QueryView>
      )}
    </Drawer>
  );
}

function TransferDetail({ transfer }: { transfer: TransferView }) {
  const { t } = useTranslation(["transfers", "common"]);
  const queryClient = useQueryClient();
  const place = usePlaceLabel();
  const worksAt = useWorksAt();
  const navigate = useNavigate();
  const canAdjust = useCan("inventory.adjust");
  const [receiving, setReceiving] = React.useState(false);
  const [closing, setClosing] = React.useState<"return" | "lost" | null>(null);
  const onTheWay = transfer.status === "in_transit";
  const arrived = transfer.lines.some((l) => l.received + l.broken > 0);
  const show = (key: keyof TransferLine) => transfer.lines.some((l) => (l[key] as number) > 0);

  const close = useMutation({
    mutationFn: ({ mode, why }: { mode: "return" | "lost"; why?: DeleteReasonInput }) =>
      window.api.closeTransfer({ id: transfer.id, date: now(), mode, why }),
    onSuccess: () => {
      invalidateBusinessData(queryClient);
      setClosing(null);
    },
  });

  const stopClosing = () => {
    setClosing(null);
    close.reset();
  };
  const column = (key: Count) => countColumn(t, key);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 text-body">
        <div className="flex items-center gap-2">
          <TransferStatus state={transferState(transfer.status, arrived)} />
          <span className="text-neutral-500">{formatDateLabel(transfer.date)}</span>
        </div>
        <p className="flex flex-wrap items-center gap-2 font-medium text-neutral-900">
          {place(transfer.fromName, transfer.fromBranchName)}
          <ArrowRight className="h-4 w-4 text-neutral-400" aria-label={t("transfers:to")} />
          {place(transfer.toName, transfer.toBranchName)}
        </p>
        {transfer.sentByName && (
          <p className="text-caption text-neutral-500">{t("transfers:sentBy", { name: transfer.sentByName })}</p>
        )}
        {transfer.note && <p className="text-caption text-neutral-700">{transfer.note}</p>}
      </div>

      <DataTable<TransferLine>
        className="shadow-none ring-0"
        rows={transfer.lines}
        getRowId={(l) => l.itemId}
        columns={[
          {
            key: "item",
            header: t("transfers:lines.item"),
            render: (l) => (
              <span>
                {l.name}
                <PackNote qty={l.sent} unitName={l.unitName} unitFactor={l.unitFactor} kind="sent" />
              </span>
            ),
          },
          column("sent"),
          ...(transfer.betweenBranches ? [column("received")] : []),
          ...(show("broken") ? [column("broken")] : []),
          ...(show("returned") ? [column("returned")] : []),
          ...(show("lost") ? [column("lost")] : []),
          ...(onTheWay ? [column("onTheWay")] : []),
        ]}
      />

      {canAdjust && onTheWay && (
        <div className="flex flex-wrap gap-2">
          {worksAt(transfer.toBranchId) && <Button onClick={() => setReceiving(true)}>{t("transfers:receive.action")}</Button>}
          {worksAt(transfer.fromBranchId, transfer.toBranchId) && (
            <>
              <Button variant="outline" onClick={() => setClosing("return")}>
                {t("transfers:close.return")}
              </Button>
              <Button variant="outline" onClick={() => setClosing("lost")}>
                {t("transfers:close.lost")}
              </Button>
            </>
          )}
        </div>
      )}
      {canAdjust && !transfer.betweenBranches && transfer.status === "received" && worksAt(transfer.fromBranchId) && (
        <Button variant="outline" className="self-start" onClick={() => setClosing("return")}>
          {t("transfers:close.takeBack")}
        </Button>
      )}
      {canAdjust &&
        transfer.betweenBranches &&
        !onTheWay &&
        transfer.lines.some((l) => l.received > 0) &&
        worksAt(transfer.toBranchId) && (
          <Button variant="outline" className="self-start" onClick={() => navigate(`/items/transfers/new?back=${transfer.id}`)}>
            {t("transfers:sendBack.action")}
          </Button>
        )}

      {receiving && <ReceiveModal transfer={transfer} onClose={() => setReceiving(false)} />}
      <DeleteDialog
        open={closing === "return"}
        title={t(transfer.betweenBranches ? "transfers:close.returnTitle" : "transfers:close.takeBackTitle", {
          number: transfer.number,
        })}
        changes={[
          t(transfer.betweenBranches ? "transfers:close.returnHint" : "transfers:close.takeBackHint", {
            from: place(transfer.fromName, transfer.fromBranchName),
          }),
        ]}
        reasons={ENTRY_DELETE_REASONS}
        confirmLabel={t(transfer.betweenBranches ? "transfers:close.return" : "transfers:close.takeBack")}
        footnote={t("transfers:close.kept")}
        onConfirm={(why) => close.mutate({ mode: "return", why })}
        onClose={stopClosing}
        isLoading={close.isPending}
        error={close.error ? ipcErrorMessage(close.error) : null}
      />
      <ConfirmDialog
        open={closing === "lost"}
        onOpenChange={(open) => !open && stopClosing()}
        title={t("transfers:close.lostTitle", { number: transfer.number })}
        description={t("transfers:close.lostHint")}
        confirmLabel={t("transfers:close.lost")}
        tone="danger"
        onConfirm={() => close.mutate({ mode: "lost" })}
        isLoading={close.isPending}
        error={close.error ? ipcErrorMessage(close.error) : null}
      />
    </div>
  );
}

/** Taking in what arrived: everything still on the way is filled in; change what didn't arrive or arrived broken. */
function ReceiveModal({ transfer, onClose }: { transfer: TransferView; onClose: () => void }) {
  const { t } = useTranslation(["transfers", "common"]);
  const queryClient = useQueryClient();
  const due = transfer.lines.filter((l) => l.onTheWay > 0);
  const [counts, setCounts] = React.useState(() =>
    Object.fromEntries(due.map((l) => [l.itemId, { received: l.onTheWay, broken: 0 }])),
  );
  const receive = useMutation({
    mutationFn: () =>
      window.api.receiveTransfer({
        id: transfer.id,
        date: now(),
        lines: due.map((l) => ({ itemId: l.itemId, ...counts[l.itemId]! })),
      }),
    onSuccess: () => {
      invalidateBusinessData(queryClient);
      onClose();
    },
  });
  const set = (itemId: string, patch: Partial<{ received: number; broken: number }>) =>
    setCounts((c) => ({ ...c, [itemId]: { ...c[itemId]!, ...patch } }));
  const nothing = due.every((l) => counts[l.itemId]!.received + counts[l.itemId]!.broken === 0);

  return (
    <Modal
      open
      onOpenChange={(open) => !open && !receive.isPending && onClose()}
      title={t("transfers:receive.title", { number: transfer.number })}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={receive.isPending}>
            {t("common:cancel")}
          </Button>
          <Button onClick={() => receive.mutate()} isLoading={receive.isPending} disabled={nothing}>
            {t("transfers:receive.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-body text-neutral-600">{t("transfers:receive.hint")}</p>
        <DataTable<TransferLine>
          className="shadow-none ring-0"
          rows={due}
          getRowId={(l) => l.itemId}
          columns={[
            { key: "item", header: t("transfers:lines.item"), render: (l) => l.name },
            countColumn(t, "onTheWay"),
            {
              key: "received",
              header: t("transfers:receive.arrivedFine"),
              align: "end",
              render: (l) => (
                <QtyInput
                  value={counts[l.itemId]!.received}
                  max={l.onTheWay - counts[l.itemId]!.broken}
                  onChange={(received) => set(l.itemId, { received })}
                  label={t("transfers:receive.arrivedFor", { name: l.name })}
                />
              ),
            },
            {
              key: "broken",
              header: t("transfers:receive.broken"),
              align: "end",
              render: (l) => (
                <QtyInput
                  value={counts[l.itemId]!.broken}
                  max={l.onTheWay - counts[l.itemId]!.received}
                  onChange={(broken) => set(l.itemId, { broken })}
                  label={t("transfers:receive.brokenFor", { name: l.name })}
                />
              ),
            },
          ]}
        />
        {receive.error && (
          <p role="alert" className="text-caption text-danger-600">
            {ipcErrorMessage(receive.error)}
          </p>
        )}
      </div>
    </Modal>
  );
}
