import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal, Select, useToast } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import { ipcErrorMessage } from "../../lib/errors";
import { invalidateBusinessData } from "../../lib/invalidate";
import type { SaleActionTarget } from "./use-sale-actions";

/** Money taken later for a sale that still owes some. */
export function RecordPaymentModal({ sale, onClose }: { sale: SaleActionTarget | null; onClose: () => void }) {
  const { t } = useTranslation(["reports", "common"]);
  const open = sale !== null;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = React.useState<number | undefined>(undefined);
  const [accountId, setAccountId] = React.useState("");

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
    enabled: open,
  });

  const mutation = useMutation({
    mutationFn: () =>
      window.api.recordSalePayment({
        saleId: sale!.id,
        amount: amount!,
        accountId,
        date: Date.now(),
      }),
    onSuccess: () => {
      invalidateBusinessData(queryClient);
      if (sale && amount) {
        toast.success(
          t("reports:sale.toast.paymentRecorded", {
            amount: formatMoney(Math.round(amount * 100)),
            invoiceNumber: sale.invoiceNumber,
          }),
        );
      }
      handleClose();
    },
  });

  function handleClose() {
    setAmount(undefined);
    setAccountId("");
    mutation.reset();
    onClose();
  }

  const errorMessage = mutation.error ? ipcErrorMessage(mutation.error) : undefined;

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("reports:sale.recordPayment.title")}
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={mutation.isPending} disabled={!amount || !accountId} onClick={() => mutation.mutate()}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label={t("reports:sale.recordPayment.account")}
          required
          value={accountId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <Input
          label={t("reports:sale.recordPayment.amount")}
          type="number"
          step="0.01"
          min={0}
          max={sale ? toRupees(sale.balance) : undefined}
          required
          value={amount ?? ""}
          error={errorMessage}
          onChange={(e) => {
            setAmount(e.target.value ? Number(e.target.value) : undefined);
            mutation.reset();
          }}
        />
      </div>
    </Modal>
  );
}
