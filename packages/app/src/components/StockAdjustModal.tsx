import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm, type DefaultValues } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Modal, Button, Select, Input, cn, useToast } from "@business-suite/ui";
import { formatExpiry, type AdjustItemStockInput, type BatchInput } from "@business-suite/core/client";
import { now, STOCK_ADJUSTMENT_REASONS_BY_DIRECTION, type StockAdjustmentReason } from "@business-suite/types";
import { ItemPicker, type PickedItem } from "./ItemPicker";
import { numberField } from "../lib/form-number";
import { useErrorToast } from "../lib/use-error-toast";
import { useUndoAction } from "../lib/use-undo-action";
import { invalidateBusinessData } from "../lib/invalidate";
import { RemakingBanner } from "./DeletedView";
import { BatchFields } from "./BatchFields";

interface StockAdjustFormValues {
  warehouseId: string;
  qty: number;
  reason: StockAdjustmentReason | "";
  note: string;
  /** Stock in of a batch item: the batch from the box. */
  batch?: BatchInput;
  /** Stock out of a batch item: the batch it leaves from ("" not chosen yet; NO_BATCH its stock without one). */
  batchId: string;
}

/** Stock out from the item's stock without a batch. */
const NO_BATCH = "no-batch";

const EMPTY_FORM: DefaultValues<StockAdjustFormValues> = {
  warehouseId: "",
  reason: "",
  note: "",
  batchId: "",
};

/**
 * One "Stock In / Out" modal for both contexts: the list-page toolbar (no item chosen
 * yet — shows the ItemPicker first) and a specific item's detail page / row menu
 * (itemId already known — skips straight to the form).
 */
export function StockAdjustModal({
  open,
  itemId: initialItemId,
  itemName,
  remakeFromId,
  onClose,
}: {
  open: boolean;
  itemId?: string | null;
  /** Shown in the success toast when the item was chosen by the caller. */
  itemName?: string;
  /** "Bring back": a deleted stock in/out to fill the form with (made again once, linked). */
  remakeFromId?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const undoAction = useUndoAction();
  const [pickedItem, setPickedItem] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [direction, setDirection] = React.useState<"in" | "out">("in");

  const itemId = initialItemId ?? pickedItem?.id ?? null;

  const { data: warehouses = [] } = useQuery({
    // Stock is counted at the branch you are at (another branch counts its own).
    queryKey: ["warehouses", "branch"],
    queryFn: () => window.api.listWarehouses("branch"),
    enabled: open,
  });

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<StockAdjustFormValues>({ defaultValues: EMPTY_FORM });

  // Each direction has its own reasons (damaged only goes out); drop one that no longer fits.
  const reason = watch("reason");
  const reasons = STOCK_ADJUSTMENT_REASONS_BY_DIRECTION[direction];
  function changeDirection(next: "in" | "out") {
    setDirection(next);
    if (reason && !STOCK_ADJUSTMENT_REASONS_BY_DIRECTION[next].includes(reason)) setValue("reason", "");
  }

  // Bring back: the deleted stock in/out fills the form; "Start empty" drops it.
  const [remaking, setRemaking] = React.useState<string | null>(null);
  const { data: deleted } = useQuery({
    queryKey: ["items", "stock-adjustment", remakeFromId],
    queryFn: () => window.api.getStockAdjustment(remakeFromId!),
    enabled: open && !!remakeFromId,
  });
  React.useEffect(() => {
    if (!open || !deleted) return;
    setPickedItem({ id: deleted.itemId, name: deleted.itemName });
    setDirection(deleted.direction);
    reset({ warehouseId: deleted.warehouseId, qty: deleted.qty, reason: deleted.reason ?? "", note: deleted.note ?? "" });
    setRemaking(deleted.id);
  }, [open, deleted, reset]);
  function startEmpty() {
    setRemaking(null);
    setPickedItem(null);
    setDirection("in");
    reset(EMPTY_FORM);
  }

  // Batch and expiry (plans/research/batches-and-expiry.md): stock in takes the box's batch, stock out picks one.
  const { data: batchInfo } = useQuery({
    queryKey: ["items", "batches", itemId],
    queryFn: () => window.api.listItemBatches({ itemId: itemId! }),
    enabled: open && !!itemId,
  });
  const needsBatch = batchInfo?.needsBatch ?? false;
  const batchOptions = [
    ...(batchInfo?.batches ?? [])
      .filter((b) => b.qty !== 0)
      .map((b) => ({
        value: b.id,
        label: [b.batchNo, b.expiresOn != null && formatExpiry(b.expiresOn), t("items:batch.left", { qty: b.qty })]
          .filter(Boolean)
          .join(" · "),
      })),
    ...(batchInfo && batchInfo.noBatchQty !== 0
      ? [{ value: NO_BATCH, label: `${t("items:batch.noBatch")} · ${t("items:batch.left", { qty: batchInfo.noBatchQty })}` }]
      : []),
  ];

  // Smart default (plan §5.10): most shops have one warehouse, so pre-pick the first.
  const selectedWarehouse = watch("warehouseId");
  React.useEffect(() => {
    if (open && !selectedWarehouse && warehouses[0]) setValue("warehouseId", warehouses[0].id);
  }, [open, selectedWarehouse, warehouses, setValue]);

  const mutation = useMutation({
    mutationFn: (input: AdjustItemStockInput) => window.api.adjustItemStock(input),
    onSuccess: (entry, input) => {
      invalidateBusinessData(queryClient);
      const name = itemName ?? pickedItem?.name ?? "";
      const signedQty = `${input.direction === "in" ? "+" : "-"}${input.qty}`;
      handleClose();
      toast.success(t("items:feedback.stockUpdated", { qty: signedQty, name }).trim(), {
        action: undoAction(() => window.api.undoStockMovement([entry.id]), t("items:feedback.stockChangeUndone")),
      });
    },
    onError: (e) => showError(e),
  });

  function submit({ batch, batchId, ...values }: StockAdjustFormValues) {
    mutation.mutate({
      ...values,
      ...(needsBatch && direction === "in" && { batch }),
      ...(needsBatch && direction === "out" && { batchId: batchId === NO_BATCH ? null : batchId }),
      note: values.note.trim() || undefined,
      itemId: itemId!,
      direction,
      date: now(),
      remadeFromId: remaking ?? undefined,
    } as AdjustItemStockInput);
  }

  function handleClose() {
    // With values: reset() alone also resets the native <form>, and the Selects' hidden native
    // selects then report "" (a "Choose a reason" error on the next open).
    reset(EMPTY_FORM);
    setPickedItem(null);
    setDirection("in");
    setRemaking(null);
    onClose();
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("items:stockInOut")}
      footer={
        itemId ? (
          <>
            <Button variant="outline" onClick={handleClose}>
              {t("common:cancel")}
            </Button>
            <Button isLoading={mutation.isPending} onClick={handleSubmit(submit)}>
              {t("common:save")}
            </Button>
          </>
        ) : undefined
      }
    >
      {!itemId ? (
        <ItemPicker goodsOnly onSelect={(item: PickedItem) => setPickedItem({ id: item.id, name: item.name })} />
      ) : (
        <form className="flex flex-col gap-4" onSubmit={handleSubmit(submit)}>
          {remaking && <RemakingBanner text={t("items:deleteStock.remaking")} onStartEmpty={startEmpty} />}
          {pickedItem && <p className="text-body font-medium text-neutral-900">{pickedItem.name}</p>}
          <div className="flex self-start overflow-hidden rounded-full border border-neutral-300 text-caption">
            <button
              type="button"
              onClick={() => changeDirection("in")}
              className={cn("px-4 py-1.5", direction === "in" ? "bg-success-50 text-success-700" : "text-neutral-600")}
            >
              {t("items:stockIn")}
            </button>
            <button
              type="button"
              onClick={() => changeDirection("out")}
              className={cn(
                "border-s border-neutral-300 px-4 py-1.5",
                direction === "out" ? "bg-danger-50 text-danger-700" : "text-neutral-600",
              )}
            >
              {t("items:stockOut")}
            </button>
          </div>
          {/* Controller: the Selects aren't native inputs; their rules must survive reset(). */}
          <Controller
            control={control}
            name="warehouseId"
            rules={{ required: t("items:transfer.warehouseRequired") }}
            render={({ field, fieldState }) => (
              <Select
                label={t("items:transfer.warehouse")}
                required
                value={field.value}
                onValueChange={field.onChange}
                error={fieldState.error?.message}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: w.name,
                }))}
              />
            )}
          />
          {needsBatch && direction === "in" && (
            <Controller
              control={control}
              name="batch"
              rules={{ validate: (b) => !!b?.batchNo.trim() || t("items:batch.numberRequired") }}
              render={({ field, fieldState }) => (
                <BatchFields value={field.value} onChange={field.onChange} errors={{ batchNo: fieldState.error?.message }} />
              )}
            />
          )}
          {needsBatch && direction === "out" && (
            <Controller
              control={control}
              name="batchId"
              rules={{ required: t("items:batch.pickRequired") }}
              render={({ field, fieldState }) => (
                <Select
                  label={t("items:batch.pick")}
                  required
                  placeholder={t("items:batch.pickPlaceholder")}
                  value={field.value}
                  onValueChange={field.onChange}
                  error={fieldState.error?.message}
                  options={batchOptions}
                />
              )}
            />
          )}
          <Input
            label={t("items:transfer.qty")}
            type="number"
            // Parts too (0.25 kg); the backend checks the item's unit (plans/research/selling-in-parts.md).
            step="any"
            min={0}
            required
            {...register("qty", { ...numberField, required: true, validate: (v) => v > 0 })}
            error={errors.qty?.message}
          />
          <Controller
            control={control}
            name="reason"
            rules={{ required: t("items:adjust.reasonRequired") }}
            render={({ field, fieldState }) => (
              <Select
                label={t("items:adjust.reason")}
                required
                placeholder={t("items:adjust.reasonPlaceholder")}
                value={field.value}
                onValueChange={field.onChange}
                error={fieldState.error?.message}
                options={reasons.map((r) => ({
                  value: r,
                  label: t(`items:adjust.reasons.${r}`),
                }))}
              />
            )}
          />
          <Input label={t("items:adjust.note")} maxLength={200} {...register("note")} />
        </form>
      )}
    </Modal>
  );
}
