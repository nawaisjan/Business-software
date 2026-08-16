import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Button, Input, Select, Modal } from "@business-suite/ui";
import type { TransferStockInput } from "@business-suite/core/client";

interface TransferFormValues {
  fromWarehouseId: string;
  toWarehouseId: string;
  qty: number;
}

export function TransferStockModal({
  open,
  itemId,
  onClose,
}: {
  open: boolean;
  itemId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const [sameWarehouseError, setSameWarehouseError] = React.useState(false);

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
  } = useForm<TransferFormValues>();

  const mutation = useMutation({
    mutationFn: (values: TransferFormValues) =>
      window.api.transferStock({ ...values, itemId: itemId!, date: Date.now() } as TransferStockInput),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-by-warehouse", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "ledger", itemId] });
      reset();
      onClose();
    },
  });

  function handleClose() {
    reset();
    setSameWarehouseError(false);
    onClose();
  }

  function submit(values: TransferFormValues) {
    if (values.fromWarehouseId === values.toWarehouseId) {
      setSameWarehouseError(true);
      return;
    }
    setSameWarehouseError(false);
    mutation.mutate(values);
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("items:transferStock")}
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={mutation.isPending} onClick={handleSubmit(submit)}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit(submit)}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("items:transfer.from")}
            required
            value={watch("fromWarehouseId")}
            onValueChange={(value) => setValue("fromWarehouseId", value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
          <Select
            label={t("items:transfer.to")}
            required
            value={watch("toWarehouseId")}
            onValueChange={(value) => setValue("toWarehouseId", value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
        </div>
        {sameWarehouseError && (
          <p role="alert" className="text-caption text-danger-600">
            {t("items:transfer.sameWarehouseError")}
          </p>
        )}
        <Input
          label={t("items:transfer.qty")}
          type="number"
          min={1}
          required
          {...register("qty", { valueAsNumber: true, required: true, min: 1 })}
          error={errors.qty?.message}
        />
      </form>
    </Modal>
  );
}
