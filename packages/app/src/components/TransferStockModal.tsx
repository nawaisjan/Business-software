import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Button, Input, Select, Modal, useToast } from "@business-suite/ui";
import { numberField } from "../lib/form-number";
import { useErrorToast } from "../lib/use-error-toast";
import { invalidateBusinessData } from "../lib/invalidate";
import { useSessionStore } from "../lib/session-store";
import { usePlaceLabel } from "../screens/transfers/transfer-parts";
import { now } from "@business-suite/types";

interface TransferFormValues {
  fromWarehouseId: string;
  toWarehouseId: string;
  qty: number;
}

/** One item's quick transfer (Items list and item page): a one-line transfer document. */
export function TransferStockModal({ open, itemId, onClose }: { open: boolean; itemId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["items", "transfers", "common"]);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const showError = useErrorToast();
  const place = usePlaceLabel();
  const userBranch = useSessionStore((s) => s.user?.branchId ?? null);
  const [sameWarehouseError, setSameWarehouseError] = React.useState(false);

  const { data: warehouses = [] } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => window.api.listWarehouses(),
    enabled: open,
  });
  const option = (w: (typeof warehouses)[number]) => ({ value: w.id, label: place(w.name, w.branchName) });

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
      window.api.createTransfer({
        fromWarehouseId: values.fromWarehouseId,
        toWarehouseId: values.toWarehouseId,
        date: now(),
        lines: [{ itemId: itemId!, qty: values.qty }],
      }),
    onSuccess: (transfer) => {
      invalidateBusinessData(queryClient);
      reset();
      onClose();
      toast.success(
        t(transfer.status === "in_transit" ? "transfers:sentToast" : "transfers:movedToast", { number: transfer.number }),
        {
          action: { label: t("transfers:view"), onClick: () => navigate(`/items/transfers?id=${transfer.id}`) },
        },
      );
    },
    onError: (e) => showError(e),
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
            // Branch staff send only their own branch's stock.
            options={warehouses.filter((w) => !userBranch || w.branchId === userBranch).map(option)}
          />
          <Select
            label={t("items:transfer.to")}
            required
            value={watch("toWarehouseId")}
            onValueChange={(value) => setValue("toWarehouseId", value)}
            options={warehouses.map(option)}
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
          {...register("qty", { ...numberField, required: true, min: 1 })}
          error={errors.qty?.message}
        />
      </form>
    </Modal>
  );
}
