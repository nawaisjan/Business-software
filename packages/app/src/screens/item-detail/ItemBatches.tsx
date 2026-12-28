import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Boxes } from "lucide-react";
import { Button, Checkbox, DataTable, EmptyState, Modal, SkeletonRows, cn, useToast } from "@business-suite/ui";
import { now } from "@business-suite/types";
import { batchInputSchema, expiryState, formatExpiry, type BatchInput } from "@business-suite/core/client";
import type { ItemBatchStock } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { BatchFields } from "../../components/BatchFields";
import { useErrorToast } from "../../lib/use-error-toast";

/** The "No batch" row: stock from before the shop tracked batches. */
const NO_BATCH = "no-batch";
type Row = ItemBatchStock | { id: typeof NO_BATCH; qty: number };
const isBatch = (r: Row): r is ItemBatchStock => r.id !== NO_BATCH;

const TAG = {
  expired: "bg-danger-50 text-danger-700",
  soon: "bg-warning-50 text-warning-800",
  stopped: "bg-neutral-100 text-neutral-700",
} as const;

function Tag({ tone, children }: { tone: keyof typeof TAG; children: React.ReactNode }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-caption font-medium", TAG[tone])}>{children}</span>;
}

/** An item's Batches tab (plans/research/batches-and-expiry.md): stock per batch, earliest expiry first. */
export function ItemBatches({ itemId, unit, canEdit }: { itemId: string; unit: string; canEdit: boolean }) {
  const { t } = useTranslation(["items", "common"]);
  const query = useQuery({ queryKey: ["items", "batches", itemId], queryFn: () => window.api.listItemBatches({ itemId }) });
  const [editing, setEditing] = React.useState<ItemBatchStock | null>(null);
  const today = now();
  const qty = (n: number) => (
    <span dir="ltr" className={cn("tabular-nums", n < 0 && "text-danger-700", n === 0 && "text-neutral-400")}>
      {n} <span className="text-neutral-500">{unit}</span>
    </span>
  );

  return (
    <>
      <QueryView query={query} loading={<SkeletonRows rows={4} columns={3} />}>
        {({ batches, noBatchQty }) => {
          const rows: Row[] = [...batches, ...(noBatchQty !== 0 ? [{ id: NO_BATCH, qty: noBatchQty } as const] : [])];
          if (rows.length === 0)
            return <EmptyState icon={Boxes} title={t("items:batch.none")} description={t("items:batch.noneHint")} />;
          return (
            <DataTable<Row>
              rows={rows}
              getRowId={(r) => r.id}
              onRowClick={(r) => isBatch(r) && setEditing(r)}
              isRowClickable={(r) => canEdit && isBatch(r)}
              columns={[
                {
                  key: "batch",
                  header: t("items:batch.number"),
                  render: (r) =>
                    isBatch(r) ? (
                      <span className="font-mono">{r.batchNo}</span>
                    ) : (
                      <span className="flex flex-col">
                        {t("items:batch.noBatch")}
                        <span className="text-caption text-neutral-500">{t("items:batch.noBatchHint")}</span>
                      </span>
                    ),
                  mobile: "title",
                },
                {
                  key: "expiry",
                  header: t("items:batch.expiryColumn"),
                  render: (r) => {
                    if (!isBatch(r)) return "—";
                    const state = expiryState(r.expiresOn, today);
                    return (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span dir="ltr" className="tabular-nums">
                          {r.expiresOn != null ? formatExpiry(r.expiresOn) : t("items:batch.noExpiry")}
                        </span>
                        {(state === "expired" || state === "soon") && <Tag tone={state}>{t(`items:batch.${state}`)}</Tag>}
                        {r.stoppedAt != null && <Tag tone="stopped">{t("items:batch.stopped")}</Tag>}
                      </span>
                    );
                  },
                  mobile: "detail",
                },
                { key: "qty", header: t("items:batch.stockColumn"), align: "end", render: (r) => qty(r.qty), mobile: "value" },
              ]}
            />
          );
        }}
      </QueryView>
      <EditBatchModal batch={editing} onClose={() => setEditing(null)} />
    </>
  );
}

/** Fixes a wrongly typed batch number or expiry, or stops selling the batch (a recall). */
function EditBatchModal({ batch, onClose }: { batch: ItemBatchStock | null; onClose: () => void }) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [value, setValue] = React.useState<BatchInput>({ batchNo: "" });
  const [stopped, setStopped] = React.useState(false);
  const [errors, setErrors] = React.useState<{ batchNo?: string; expiresOn?: string }>({});
  React.useEffect(() => {
    if (!batch) return;
    setValue({ batchNo: batch.batchNo, expiresOn: batch.expiresOn });
    setStopped(batch.stoppedAt != null);
    setErrors({});
  }, [batch]);

  const save = useMutation({
    mutationFn: () => window.api.updateBatch({ ...value, batchId: batch!.id, stopped }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["items", "batches"] });
      toast.success(t("items:batch.saved"));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const submit = () => {
    const checked = batchInputSchema.safeParse(value);
    if (!checked.success) {
      const issue = (field: string) => checked.error.issues.find((i) => i.path[0] === field)?.message;
      return setErrors({ batchNo: issue("batchNo"), expiresOn: issue("expiresOn") });
    }
    save.mutate();
  };

  return (
    <Modal
      open={!!batch}
      onOpenChange={(o) => !o && onClose()}
      title={t("items:batch.edit")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={save.isPending} onClick={submit}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <BatchFields value={value} onChange={setValue} errors={errors} />
        <Checkbox
          label={t("items:batch.stop")}
          hint={t("items:batch.stopHint")}
          checked={stopped}
          onChange={(e) => setStopped(e.target.checked)}
        />
      </form>
    </Modal>
  );
}
