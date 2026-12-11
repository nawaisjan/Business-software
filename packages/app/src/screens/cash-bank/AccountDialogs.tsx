import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Wallet, Landmark, Smartphone } from "lucide-react";
import { Button, ConfirmDialog, Input, Modal, Select, cn, useToast } from "@business-suite/ui";
import { formatMoney, toPaisa, type AccountType } from "@business-suite/types";
import { createAccountSchema, type CreateAccountInput } from "@business-suite/core/client";
import type { AccountWithBalance } from "@business-suite/core";
import { numberField } from "../../lib/form-number";
import { invalidateBusinessData } from "../../lib/invalidate";
import { useErrorToast } from "../../lib/use-error-toast";
import { ipcErrorMessage } from "../../lib/errors";

/** One icon per kind of account, used on cards, lists and the account form. */
export const ACCOUNT_ICONS: Record<AccountType, typeof Wallet> = { cash: Wallet, bank: Landmark, wallet: Smartphone };

type AccountForm = CreateAccountInput;
const blankAccount: AccountForm = { type: "bank", name: "", accountNumber: "", openingBalance: 0 };

/** Add a bank or wallet, or edit one (name, number, Bank ⇄ Wallet). Cash in hand can only be renamed. */
export function AccountModal({
  open,
  account,
  onClose,
}: {
  open: boolean;
  account: AccountWithBalance | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const { control, register, handleSubmit, reset, watch, formState } = useForm<AccountForm>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: blankAccount,
  });
  React.useEffect(() => {
    if (open)
      reset(account ? { type: account.type, name: account.name, accountNumber: account.accountNumber ?? "" } : blankAccount);
  }, [open, account, reset]);

  const mutation = useMutation({
    mutationFn: (v: AccountForm) => (account ? window.api.updateAccount({ ...v, id: account.id }) : window.api.createAccount(v)),
    onSuccess: (saved) => {
      invalidateBusinessData(queryClient);
      toast.success(t(account ? "cashBank:toast.saved" : "cashBank:toast.added", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const submit = handleSubmit((v) => mutation.mutate(v));
  const type = watch("type");

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={account ? t("cashBank:accountForm.editTitle", { name: account.name }) : t("cashBank:accountForm.addTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {type !== "cash" && (
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <div role="radiogroup" aria-label={t("cashBank:accountForm.kind")} className="grid grid-cols-2 gap-2">
                {(["bank", "wallet"] as const).map((kind) => {
                  const Icon = ACCOUNT_ICONS[kind];
                  return (
                    <button
                      key={kind}
                      type="button"
                      role="radio"
                      aria-checked={field.value === kind}
                      onClick={() => field.onChange(kind)}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2.5 text-body",
                        field.value === kind
                          ? "border-accent-600 bg-accent-50 text-neutral-900"
                          : "border-neutral-200 text-neutral-600 hover:bg-neutral-50",
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {t(`cashBank:accountForm.${kind}`)}
                    </button>
                  );
                })}
              </div>
            )}
          />
        )}
        <Input
          label={t("cashBank:accountForm.name")}
          required
          maxLength={60}
          placeholder={type === "cash" ? undefined : t(`cashBank:accountForm.namePlaceholder.${type}`)}
          {...register("name")}
          error={formState.errors.name?.message}
        />
        {type !== "cash" && (
          <Input
            label={t("cashBank:accountForm.number")}
            hint={t("cashBank:accountForm.numberHint")}
            maxLength={40}
            {...register("accountNumber")}
            error={formState.errors.accountNumber?.message}
          />
        )}
        {!account && (
          <Input
            label={t("cashBank:accountForm.startingBalance")}
            hint={t("cashBank:accountForm.startingBalanceHint")}
            type="number"
            step="0.01"
            {...register("openingBalance", numberField)}
            error={formState.errors.openingBalance?.message}
          />
        )}
      </form>
    </Modal>
  );
}

/** Close an account that isn't used any more (money moved out first), or reopen a closed one. */
export function CloseAccountDialog({
  account,
  onClose,
  onMoveMoney,
}: {
  account: AccountWithBalance | null;
  onClose: () => void;
  /** Money still in it: offer to move it out first. */
  onMoveMoney: (account: AccountWithBalance) => void;
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (id: string) => window.api.closeAccount({ id, closed: true }),
    onSuccess: (closed) => {
      invalidateBusinessData(queryClient);
      toast.success(t("cashBank:close.done", { name: closed.name }));
      onClose();
    },
  });
  const notEmpty = account != null && account.balance !== 0;
  return (
    <ConfirmDialog
      open={account != null}
      onOpenChange={(o) => {
        if (o) return;
        mutation.reset();
        onClose();
      }}
      title={t("cashBank:close.title", { name: account?.name ?? "" })}
      description={
        notEmpty
          ? t("cashBank:close.notEmpty", { name: account.name, amount: formatMoney(account.balance) })
          : t("cashBank:close.description")
      }
      confirmLabel={notEmpty ? t("cashBank:moveMoney.button") : t("cashBank:close.action")}
      tone={notEmpty ? "default" : "danger"}
      onConfirm={() => {
        if (!account) return;
        if (notEmpty) onMoveMoney(account);
        else mutation.mutate(account.id);
      }}
      error={mutation.error ? ipcErrorMessage(mutation.error) : null}
      isLoading={mutation.isPending}
    />
  );
}

interface MoveMoneyFormValues {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  note: string;
}

/**
 * Move money between the shop's own accounts (cash ⇄ bank, bank ⇄ bank): not income or
 * expense (plans/research/accounting.md). Warns, but doesn't stop, when the amount is more
 * than the account holds (another till may have added money it hasn't synced yet).
 */
export function MoveMoneyModal({
  open,
  accounts,
  fromId,
  onClose,
}: {
  open: boolean;
  accounts: AccountWithBalance[];
  /** Start from this account (moving money out before closing it); else from cash. */
  fromId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const { control, register, handleSubmit, watch, reset, formState } = useForm<MoveMoneyFormValues>();

  // Each time it opens: from cash to the first bank (the usual evening deposit).
  React.useEffect(() => {
    if (!open) return;
    const from = accounts.find((a) => a.id === fromId) ?? accounts.find((a) => a.type === "cash") ?? accounts[0];
    const to = accounts.find((a) => a.id !== from?.id);
    reset({ fromAccountId: from?.id ?? "", toAccountId: to?.id ?? "", note: "" });
  }, [open, accounts, fromId, reset]);

  const mutation = useMutation({
    mutationFn: (values: MoveMoneyFormValues) =>
      window.api.transferMoney({ ...values, note: values.note.trim() || undefined, date: Date.now() }),
    onSuccess: (_, values) => {
      invalidateBusinessData(queryClient);
      const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
      toast.success(
        t("cashBank:moveMoney.done", {
          amount: formatMoney(toPaisa(values.amount)),
          from: name(values.fromAccountId),
          to: name(values.toAccountId),
        }),
      );
      onClose();
    },
    onError: (e) => showError(e),
  });

  const from = accounts.find((a) => a.id === watch("fromAccountId"));
  const amount = watch("amount");
  const options = accounts.map((a) => ({ value: a.id, label: a.name }));
  const submit = handleSubmit((v) => mutation.mutate(v));

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("cashBank:moveMoney.title")}
      description={t("cashBank:moveMoney.hint")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            {t("cashBank:moveMoney.save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Controller
          control={control}
          name="fromAccountId"
          rules={{ required: t("cashBank:moveMoney.chooseFrom") }}
          render={({ field, fieldState }) => (
            <Select
              label={t("cashBank:moveMoney.from")}
              required
              value={field.value}
              onValueChange={field.onChange}
              error={fieldState.error?.message}
              options={options}
            />
          )}
        />
        <Controller
          control={control}
          name="toAccountId"
          rules={{
            required: t("cashBank:moveMoney.chooseTo"),
            validate: (to, values) => to !== values.fromAccountId || t("cashBank:moveMoney.sameAccount"),
          }}
          render={({ field, fieldState }) => (
            <Select
              label={t("cashBank:moveMoney.to")}
              required
              value={field.value}
              onValueChange={field.onChange}
              error={fieldState.error?.message}
              options={options}
            />
          )}
        />
        <Input
          label={t("cashBank:money.amount")}
          type="number"
          min={0.01}
          step="0.01"
          required
          {...register("amount", { ...numberField, required: true, min: 0.01 })}
          error={formState.errors.amount?.message}
          hint={
            from
              ? toPaisa(amount || 0) > from.balance
                ? t("cashBank:moveMoney.overBalance", { name: from.name, amount: formatMoney(from.balance) })
                : t("cashBank:moveMoney.available", { amount: formatMoney(from.balance) })
              : undefined
          }
        />
        <Input
          label={t("cashBank:moveMoney.note")}
          placeholder={t("cashBank:moveMoney.notePlaceholder")}
          maxLength={200}
          {...register("note")}
        />
      </form>
    </Modal>
  );
}
