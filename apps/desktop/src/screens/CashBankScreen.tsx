import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Wallet, Landmark, Plus, ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { Button, Input, Card, Modal, MetricCard, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { createAccountSchema, type CreateAccountInput } from "@business-suite/core/client";
import type { AccountWithBalance } from "@business-suite/core";

interface TransactionFormValues {
  direction: "in" | "out";
  amount: number;
  reason?: string;
}

function TransactionModal({
  account,
  onClose,
}: {
  account: AccountWithBalance | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<TransactionFormValues>({ defaultValues: { direction: "in" } });

  const mutation = useMutation({
    mutationFn: (values: TransactionFormValues) =>
      window.api.recordAccountTransaction({
        accountId: account!.id,
        direction: values.direction,
        amount: values.amount,
        reason: values.reason,
        date: Date.now(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      reset({ direction: "in" });
      onClose();
    },
  });

  const direction = watch("direction");
  const isCash = account?.type === "cash";

  return (
    <Modal
      open={account !== null}
      onOpenChange={(open) => !open && onClose()}
      title={
        account
          ? isCash
            ? t("cashBank:transactionModal.cashTitle")
            : t("cashBank:transactionModal.bankTitle", { name: account.name })
          : ""
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit((v) => mutation.mutate(v))} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
        <div className="flex gap-2">
          <Button
            type="button"
            variant={direction === "in" ? "primary" : "outline"}
            onClick={() => setValue("direction", "in")}
            className="flex-1"
          >
            <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
            {isCash ? t("cashBank:transactionModal.cashIn") : t("cashBank:transactionModal.deposit")}
          </Button>
          <Button
            type="button"
            variant={direction === "out" ? "primary" : "outline"}
            onClick={() => setValue("direction", "out")}
            className="flex-1"
          >
            <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
            {isCash ? t("cashBank:transactionModal.cashOut") : t("cashBank:transactionModal.withdraw")}
          </Button>
        </div>
        <Input
          label={t("cashBank:transactionModal.amount")}
          type="number"
          min={0.01}
          step="0.01"
          required
          {...register("amount", { valueAsNumber: true, required: true, min: 0.01 })}
          error={errors.amount?.message}
        />
        <Input
          label={t("cashBank:transactionModal.reason")}
          placeholder={t("cashBank:transactionModal.reasonPlaceholder")}
          {...register("reason")}
        />
      </form>
    </Modal>
  );
}

function AddBankAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateAccountInput>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: { type: "bank", openingBalance: 0 },
  });

  const mutation = useMutation({
    mutationFn: (input: CreateAccountInput) => window.api.createAccount(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      reset({ type: "bank", openingBalance: 0 });
      onClose();
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("cashBank:addBankAccountModal.title")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit((v) => mutation.mutate(v))} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
        <Input
          label={t("cashBank:addBankAccountModal.accountName")}
          required
          {...register("name")}
          error={errors.name?.message}
        />
        <Input
          label={t("cashBank:addBankAccountModal.openingBalance")}
          type="number"
          step="0.01"
          {...register("openingBalance", { valueAsNumber: true })}
          error={errors.openingBalance?.message}
        />
      </form>
    </Modal>
  );
}

export function CashBankScreen() {
  const { t } = useTranslation(["cashBank", "common"]);
  const [txnAccount, setTxnAccount] = React.useState<AccountWithBalance | null>(null);
  const [addBankOpen, setAddBankOpen] = React.useState(false);

  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts(),
  });

  const cashAccount = accounts.find((a) => a.type === "cash") ?? null;
  const bankAccounts = accounts.filter((a) => a.type === "bank");

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{t("cashBank:title")}</h1>

      {cashAccount && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <MetricCard
            label={t("cashBank:cashInHand")}
            value={isLoading ? "…" : formatMoney(cashAccount.balance)}
            icon={Wallet}
          />
          <div className="flex items-center">
            <Button onClick={() => setTxnAccount(cashAccount)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("cashBank:addCashTransaction")}
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-headline text-neutral-900">{t("cashBank:bankAccounts")}</h2>
          <Button variant="outline" onClick={() => setAddBankOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("cashBank:addBank")}
          </Button>
        </div>

        {!isLoading && bankAccounts.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title={t("cashBank:emptyBankAccounts.title")}
            description={t("cashBank:emptyBankAccounts.description")}
            action={<Button onClick={() => setAddBankOpen(true)}>{t("cashBank:addBank")}</Button>}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bankAccounts.map((account) => (
              <Card key={account.id} className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Landmark className="h-5 w-5 text-neutral-400" aria-hidden="true" />
                  <span className="text-body font-medium text-neutral-900">{account.name}</span>
                </div>
                <span className="text-headline text-neutral-900">{formatMoney(account.balance)}</span>
                <Button variant="outline" size="sm" onClick={() => setTxnAccount(account)}>
                  {t("cashBank:depositWithdraw")}
                </Button>
              </Card>
            ))}
          </div>
        )}
      </div>

      <TransactionModal account={txnAccount} onClose={() => setTxnAccount(null)} />
      <AddBankAccountModal open={addBankOpen} onClose={() => setAddBankOpen(false)} />
    </div>
  );
}
