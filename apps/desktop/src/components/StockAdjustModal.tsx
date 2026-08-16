import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Modal, Button, Select, Input, cn } from "@business-suite/ui";
import type { AdjustItemStockInput } from "@business-suite/core/client";
import { ItemPicker, type PickedItem } from "./ItemPicker";

interface StockAdjustFormValues {
  warehouseId: string;
  qty: number;
}

/**
 * One "Stock In / Out" modal for both contexts: the list-page toolbar (no item chosen
 * yet — shows the ItemPicker first) and a specific item's detail page / row menu
 * (itemId already known — skips straight to the form).
 */
export function StockAdjustModal({
  open,
  itemId: initialItemId,
  onClose,
}: {
  open: boolean;
  itemId?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const [pickedItem, setPickedItem] = React.useState<{ id: string; name: string } | null>(null);
  const [direction, setDirection] = React.useState<"in" | "out">("in");

  const itemId = initialItemId ?? pickedItem?.id ?? null;

  const { data: warehouses = [] } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => window.api.listWarehouses(),
    enabled: open,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<StockAdjustFormValues>();

  const mutation = useMutation({
    mutationFn: (values: StockAdjustFormValues) =>
      window.api.adjustItemStock({ ...values, itemId: itemId!, direction, date: Date.now() } as AdjustItemStockInput),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-by-warehouse", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "ledger", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-summary"] });
      handleClose();
    },
  });

  function handleClose() {
    reset();
    setPickedItem(null);
    setDirection("in");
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
            <Button isLoading={mutation.isPending} onClick={handleSubmit((v) => mutation.mutate(v))}>
              {t("common:save")}
            </Button>
          </>
        ) : undefined
      }
    >
      {!itemId ? (
        <ItemPicker onSelect={(item: PickedItem) => setPickedItem({ id: item.id, name: item.name })} />
      ) : (
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
          {pickedItem && <p className="text-body font-medium text-neutral-900">{pickedItem.name}</p>}
          <div className="flex self-start overflow-hidden rounded-full border border-neutral-300 text-caption">
            <button
              type="button"
              onClick={() => setDirection("in")}
              className={cn("px-4 py-1.5", direction === "in" ? "bg-success-50 text-success-700" : "text-neutral-600")}
            >
              {t("items:stockIn")}
            </button>
            <button
              type="button"
              onClick={() => setDirection("out")}
              className={cn(
                "border-s border-neutral-300 px-4 py-1.5",
                direction === "out" ? "bg-danger-50 text-danger-700" : "text-neutral-600",
              )}
            >
              {t("items:stockOut")}
            </button>
          </div>
          <Select
            label={t("items:transfer.warehouse")}
            required
            value={watch("warehouseId")}
            onValueChange={(value) => setValue("warehouseId", value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
          <Input
            label={t("items:transfer.qty")}
            type="number"
            min={1}
            required
            {...register("qty", { valueAsNumber: true, required: true, min: 1 })}
            error={errors.qty?.message}
          />
        </form>
      )}
    </Modal>
  );
}
