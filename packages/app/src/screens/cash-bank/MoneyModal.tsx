import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { Button, Input, Modal, Select, useToast } from "@business-suite/ui";
import { formatMoney, MONEY_ENTRY_KINDS, MONEY_IN_KINDS, type MoneyEntryKind } from "@business-suite/types";
import type { AccountWithBalance, DeletedMoneyEntry } from "@business-suite/core";
import { dateInputValue, parseDateInputStart } from "../../lib/date-range";
import { invalidateBusinessData } from "../../lib/invalidate";
import { ipcErrorMessage } from "../../lib/errors";

const KINDS = {
  in: MONEY_ENTRY_KINDS.filter((k) => MONEY_IN_KINDS.includes(k)),
  out: MONEY_ENTRY_KINDS.filter((k) => !MONEY_IN_KINDS.includes(k)),
};

/** Query keys the money screens read; refreshed after every money entry. */
export const MONEY_QUERY_KEYS = [["loans"], ["income-categories"]];

/**
 * Money in or out of one account by hand (plans/research/accounting.md, step 4): the owner's
 * money, a loan, other income or a correction. Each kind lands on its own account in the books;
 * paying a bill is an expense, so "out" points there instead. Give it a new `key` each time it
 * opens so the form starts empty.
 */
export function MoneyModal({
  open,
  accounts,
  initialKind = "owner_in",
  title,
  from,
  onClose,
}: {
  open: boolean;
  /** Open accounts to choose from; starts on cash in hand. */
  accounts: AccountWithBalance[];
  /** What it starts on (Cash & Bank → Loans starts on a loan taken). */
  initialKind?: MoneyEntryKind;
  /** The button's own words (Cash & Bank → Cash says "Cash in / out"). */
  title?: string;
  /** Bring back: starts filled from this deleted entry, saved as a new one linked to it. */
  from?: DeletedMoneyEntry | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [accountId, setAccountId] = React.useState(
    () => from?.accountId ?? (accounts.find((a) => a.type === "cash") ?? accounts[0])?.id ?? "",
  );
  const { data: loans = [] } = useQuery({ queryKey: ["loans"], queryFn: () => window.api.listLoans(), enabled: open });
  const { data: categories = [] } = useQuery({
    queryKey: ["income-categories"],
    queryFn: () => window.api.listIncomeCategories(),
    enabled: open,
  });

  const startKind = from?.kind ?? initialKind;
  const [direction, setDirection] = React.useState<"in" | "out">(MONEY_IN_KINDS.includes(startKind) ? "in" : "out");
  const [kind, setKind] = React.useState<MoneyEntryKind>(startKind);
  const [amount, setAmount] = React.useState(from ? String(from.amount / 100) : "");
  const [interest, setInterest] = React.useState(from?.interest ? String(from.interest / 100) : "");
  const [lender, setLender] = React.useState(from?.kind === "loan_taken" ? (from.lender ?? "") : "");
  const [loanId, setLoanId] = React.useState(from?.kind === "loan_repaid" ? (from.loanId ?? "") : "");
  const [category, setCategory] = React.useState(from?.category ?? "");
  const [date, setDate] = React.useState(() => dateInputValue(from?.date ?? Date.now()));
  const [note, setNote] = React.useState(from?.note ?? "");

  const owing = loans.filter((l) => l.owed > 0);
  const chosenLoan = loans.find((l) => l.id === (loanId || owing[0]?.id));

  const mutation = useMutation({
    mutationFn: () => {
      const existing = loans.find((l) => l.lender.toLowerCase() === lender.trim().toLowerCase());
      return window.api.recordMoney({
        accountId,
        kind,
        amount: Number(amount),
        interest: kind === "loan_repaid" && interest ? Number(interest) : undefined,
        loanId: kind === "loan_repaid" ? chosenLoan?.id : kind === "loan_taken" ? existing?.id : undefined,
        lender: kind === "loan_taken" && !existing ? lender.trim() : undefined,
        category: kind === "other_income" ? category.trim() : undefined,
        note: note.trim() || undefined,
        // Today keeps the current time (so the list orders correctly); a past date starts that day.
        date: date === dateInputValue(Date.now()) ? Date.now() : (parseDateInputStart(date) ?? Date.now()),
        remadeFromId: from?.id,
      });
    },
    onSuccess: (entry) => {
      invalidateBusinessData(queryClient);
      for (const queryKey of MONEY_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey });
      toast.success(
        t("cashBank:money.saved", { kind: t(`cashBank:money.kinds.${entry.kind}`), amount: formatMoney(entry.amount) }),
      );
      onClose();
    },
  });

  const pickDirection = (next: "in" | "out") => {
    setDirection(next);
    setKind(KINDS[next][0]!);
    mutation.reset();
  };
  const valid =
    !!accountId &&
    Number(amount) > 0 &&
    (kind !== "loan_taken" || lender.trim().length > 0) &&
    (kind !== "loan_repaid" || (!!chosenLoan && Number(interest || 0) <= Number(amount))) &&
    (kind !== "other_income" || category.trim().length > 0);
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (valid && !mutation.isPending) mutation.mutate();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title ?? t("cashBank:money.button")}
      description={from ? t("cashBank:deleted.remaking") : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={() => submit()} disabled={!valid} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <Select
          label={t("cashBank:money.account")}
          required
          value={accountId}
          onValueChange={(v) => v && setAccountId(v)}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <div className="flex gap-2" role="group" aria-label={t("cashBank:money.direction")}>
          {(["in", "out"] as const).map((d) => (
            <Button
              key={d}
              type="button"
              variant={direction === d ? "primary" : "outline"}
              aria-pressed={direction === d}
              onClick={() => pickDirection(d)}
              className="flex-1"
            >
              {d === "in" ? (
                <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
              )}
              {t(`cashBank:money.${d}`)}
            </Button>
          ))}
        </div>
        <Select
          label={t("cashBank:money.what")}
          required
          value={kind}
          onValueChange={(v) => v && setKind(v as MoneyEntryKind)}
          options={KINDS[direction].map((k) => ({ value: k, label: t(`cashBank:money.kinds.${k}`) }))}
          hint={t(`cashBank:money.hints.${kind}`)}
        />
        {direction === "out" && (
          <p className="text-caption text-neutral-500">
            {t("cashBank:money.expenseHint")}{" "}
            <Link to="/expenses" className="font-medium text-accent-600 hover:text-accent-700 hover:underline">
              {t("cashBank:money.goToExpenses")}
            </Link>
          </p>
        )}

        {kind === "loan_taken" && (
          <div>
            <Input
              label={t("cashBank:money.lender")}
              required
              list="money-lenders"
              maxLength={60}
              value={lender}
              onChange={(e) => setLender(e.target.value)}
              placeholder={t("cashBank:money.lenderPlaceholder")}
            />
            <datalist id="money-lenders">
              {loans.map((l) => (
                <option key={l.id} value={l.lender} />
              ))}
            </datalist>
          </div>
        )}
        {kind === "loan_repaid" &&
          (owing.length ? (
            <Select
              label={t("cashBank:money.loan")}
              required
              value={chosenLoan?.id ?? ""}
              onValueChange={setLoanId}
              options={owing.map((l) => ({
                value: l.id,
                label: t("cashBank:money.loanOption", { lender: l.lender, amount: formatMoney(l.owed) }),
              }))}
            />
          ) : (
            <p role="status" className="text-body text-neutral-600">
              {t("cashBank:money.noLoans")}
            </p>
          ))}
        {kind === "other_income" && (
          <div>
            <Input
              label={t("cashBank:money.category")}
              required
              list="income-categories"
              maxLength={60}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t("cashBank:money.categoryPlaceholder")}
            />
            <datalist id="income-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={kind === "loan_repaid" ? t("cashBank:money.amountPaid") : t("cashBank:money.amount")}
            required
            type="number"
            min={0}
            step="any"
            autoFocus
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {kind === "loan_repaid" && (
            <Input
              label={t("cashBank:money.interest")}
              type="number"
              min={0}
              step="any"
              value={interest}
              onChange={(e) => setInterest(e.target.value)}
              hint={t("cashBank:money.interestHint")}
              error={amount && Number(interest || 0) > Number(amount) ? t("cashBank:money.interestTooBig") : undefined}
            />
          )}
          <Input
            label={t("common:date")}
            type="date"
            value={date}
            max={dateInputValue(Date.now())}
            onChange={(e) => setDate(e.target.value)}
          />
          <Input label={t("common:notes")} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {mutation.error && (
          <p role="alert" className="text-caption text-danger-600">
            {ipcErrorMessage(mutation.error)}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
