import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Ban, HandCoins, Printer } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  StatCard,
  cn,
  useToast,
  useIsPhone,
  type DataTableSelection,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ExpenseList, ExpenseRow } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { DateRangeButton } from "../components/ListToolbar";
import { PageHeader } from "../components/PageHeader";
import { BranchFilter, useBranchView } from "../components/BranchFilter";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";
import { dateInputValue, formatDateLabel, getThisMonthRange, parseDateInputStart, type DateRange } from "../lib/date-range";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useCan } from "../lib/use-can";
import { useSearchParamAction } from "../lib/use-search-param-action";
import { ExportMenu } from "../components/ExportMenu";
import { exportList, PrintList, useDocumentSelection, type ListColumn } from "../components/DocumentSelection";

/**
 * Money paid out to run the shop (plans/research/expenses.md): the period's expenses with their
 * total; "Add expense" opens the form. Wrong entries are voided, not deleted.
 */
export function ExpensesScreen() {
  const { t } = useTranslation(["expenses", "common"]);
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const { branchId } = useBranchView();
  const query = useQuery({
    queryKey: ["expenses", range.start, range.end, branchId],
    queryFn: () => window.api.listExpenses(range.start, range.end, branchId),
  });
  const [adding, setAdding] = React.useState(false);
  // Opened from "Record expense" (command palette, the phone's "+"): /expenses?new=1
  useSearchParamAction("new", () => setAdding(true));
  const isPhone = useIsPhone();

  const columns: ListColumn<ExpenseRow>[] = [
    { header: t("common:date"), get: (r) => formatDateLabel(r.date) },
    { header: t("expenses:category"), get: (r) => r.category },
    { header: t("expenses:paidFrom"), get: (r) => r.accountName ?? "" },
    { header: t("expenses:paidTo"), get: (r) => r.partyName ?? "" },
    { header: t("common:notes"), get: (r) => r.note ?? "" },
    { header: t("expenses:amount"), get: (r) => r.amount, money: true },
    { header: t("expenses:voidedBadge"), get: (r) => (r.voidedAt ? t("expenses:voidedBadge") : "") },
  ];
  // Tick expenses → a printed list of them with their total (voided ones left out), or export just those rows.
  const [printing, setPrinting] = React.useState<ExpenseRow[] | null>(null);
  const selection = useDocumentSelection({
    rows: query.data?.rows ?? [],
    getId: (r) => r.id,
    amountOf: (r) => (r.voidedAt ? 0 : r.amount),
    actions: (ticked) => {
      const live = ticked.filter((r) => !r.voidedAt);
      return (
        <>
          <Button size="sm" disabled={live.length === 0} onClick={() => setPrinting(live)}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {t("common:list.printList")}
          </Button>
          <ExportMenu onExport={(format) => exportList("expenses", columns, ticked, format)} />
        </>
      );
    },
  });
  if (printing) {
    return (
      <PrintList
        title={t("expenses:title")}
        // Up to the amount, which the list adds up.
        columns={columns.slice(0, 6)}
        rows={printing}
        getId={(r) => r.id}
        total={printing.reduce((s, r) => s + r.amount, 0)}
        onDone={() => setPrinting(null)}
        backLabel={t("expenses:title")}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("expenses:title")}
        toolbar={
          <>
            <DateRangeButton range={range} onChange={setRange} />
            <BranchFilter />
          </>
        }
        actions={
          <>
            <ExportMenu
              disabled={!query.data?.rows.length}
              onExport={(format) => query.data && exportList("expenses", columns, query.data.rows, format)}
            />
          </>
        }
        primary={{ label: t("expenses:add"), onClick: () => setAdding(true) }}
        // Phones: on the coloured band.
        summary={!!query.data?.rows.length && <ExpenseSummary list={query.data} />}
      />
      <QueryView
        query={query}
        loading={
          <>
            <Skeleton className="h-28 w-full rounded-xl" />
            <SkeletonRows rows={5} columns={5} />
          </>
        }
      >
        {(list) =>
          list.rows.length === 0 ? (
            <EmptyState
              icon={HandCoins}
              title={t("expenses:emptyTitle")}
              description={t("expenses:emptyDescription")}
              action={<Button onClick={() => setAdding(true)}>{t("expenses:add")}</Button>}
            />
          ) : (
            <>
              {!isPhone && <ExpenseSummary list={list} />}
              <ExpenseTable rows={list.rows} total={list.total} selection={selection} />
            </>
          )
        }
      </QueryView>
      <AddExpenseModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function AddExpenseModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation(["expenses", "common"]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ["expense-categories"],
    queryFn: () => window.api.listExpenseCategories(),
  });
  const cashId = accounts.find((a) => a.type === "cash")?.id ?? "";
  const [amount, setAmount] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [date, setDate] = React.useState(() => dateInputValue(Date.now()));
  const [party, setParty] = React.useState<PickedParty | null>(null);
  const [note, setNote] = React.useState("");

  const mutation = useMutation({
    mutationFn: () =>
      window.api.createExpense({
        amount: Number(amount),
        category: category.trim(),
        accountId: accountId || cashId,
        partyId: party?.id ?? null,
        note: note.trim() || undefined,
        // Today keeps the current time (so the list orders correctly); a past date starts that day.
        date: date === dateInputValue(Date.now()) ? Date.now() : (parseDateInputStart(date) ?? Date.now()),
      }),
    onSuccess: (expense) => {
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["expense-categories"] });
      toast.success(
        t("expenses:saved", {
          category: expense.category,
          amount: formatMoney(expense.amount),
        }),
      );
      setAmount("");
      setNote("");
      setParty(null);
      onClose();
    },
  });

  const valid = Number(amount) > 0 && category.trim().length > 0 && (accountId || cashId);

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          mutation.reset();
          onClose();
        }
      }}
      title={t("expenses:add")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancelAction")}
          </Button>
          <Button type="submit" form="add-expense" disabled={!valid} isLoading={mutation.isPending}>
            {t("expenses:save")}
          </Button>
        </>
      }
    >
      <form
        id="add-expense"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !mutation.isPending) mutation.mutate();
        }}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <Input
          label={t("expenses:amount")}
          required
          type="number"
          min={0}
          step="any"
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <div>
          <Input
            label={t("expenses:category")}
            required
            list="expense-categories"
            maxLength={60}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder={t("expenses:categoryPlaceholder")}
          />
          <datalist id="expense-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <Select
          label={t("expenses:paidFrom")}
          required
          value={accountId || cashId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <Input
          label={t("common:date")}
          type="date"
          value={date}
          max={dateInputValue(Date.now())}
          onChange={(e) => setDate(e.target.value)}
        />
        <PartyPicker label={t("expenses:paidTo")} noneLabel={t("expenses:noPayee")} value={party} onChange={setParty} />
        <Input
          label={t("common:notes")}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("expenses:notePlaceholder")}
        />
        {mutation.error && (
          <p role="alert" className="text-caption text-danger-600 sm:col-span-2">
            {ipcErrorMessage(mutation.error)}
          </p>
        )}
      </form>
    </Modal>
  );
}

/** The period at a glance: what went out, how many entries, and where most of it went. */
function ExpenseSummary({ list }: { list: ExpenseList }) {
  const { t } = useTranslation("expenses");
  const top = list.byCategory[0];
  return (
    <StatCard className="max-sm:grid-cols-2 sm:grid-cols-3">
      <Stat tile label={t("summary.spent")} value={formatMoney(list.total)} size="lg" className="max-sm:col-span-2" />
      <Stat tile label={t("summary.entries")} value={list.rows.filter((r) => !r.voidedAt).length} />
      <Stat tile label={t("summary.topCategory")} value={top ? top.category : "—"} detail={top && formatMoney(top.total)} />
    </StatCard>
  );
}

function ExpenseTable({ rows, total, selection }: { rows: ExpenseRow[]; total: number; selection: DataTableSelection }) {
  const { t } = useTranslation(["expenses", "common"]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const canVoid = useCan("expenses.void");
  const [target, setTarget] = React.useState<ExpenseRow | null>(null);
  const voidMutation = useMutation({
    mutationFn: (row: ExpenseRow) => window.api.voidExpense(row.id),
    onSuccess: (_v, row) => {
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast.success(
        t("expenses:voided", {
          category: row.category,
          amount: formatMoney(row.amount),
        }),
      );
      setTarget(null);
    },
  });

  return (
    <>
      <DataTable<ExpenseRow>
        rows={rows}
        getRowId={(r) => r.id}
        selection={selection}
        totals={{
          label: t("expenses:total"),
          values: { amount: formatMoney(total) },
        }}
        columns={[
          {
            key: "date",
            header: t("common:date"),
            render: (r) => formatDateLabel(r.date),
          },
          {
            key: "category",
            mobile: "title",
            header: t("expenses:category"),
            render: (r) => (
              <span className={cn("flex flex-col", r.voidedAt && "text-neutral-400 line-through")}>
                {r.category}
                {r.note && <span className="text-caption text-neutral-500">{r.note}</span>}
              </span>
            ),
          },
          {
            key: "paidFrom",
            header: t("expenses:paidFrom"),
            render: (r) => r.accountName ?? "—",
          },
          {
            key: "paidTo",
            header: t("expenses:paidTo"),
            render: (r) => r.partyName ?? "—",
          },
          {
            key: "amount",
            mobile: "value",
            header: t("expenses:amount"),
            align: "end",
            render: (r) =>
              r.voidedAt ? (
                <span className="text-neutral-400">
                  <span className="line-through">{formatMoney(r.amount)}</span> · {t("expenses:voidedBadge")}
                </span>
              ) : (
                formatMoney(r.amount)
              ),
          },
          {
            key: "actions",
            header: "",
            align: "end",
            render: (r) =>
              canVoid && !r.voidedAt ? (
                <button
                  type="button"
                  onClick={() => setTarget(r)}
                  aria-label={t("expenses:voidFor", {
                    category: r.category,
                    amount: formatMoney(r.amount),
                  })}
                  className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
                >
                  <Ban className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null,
          },
        ]}
      />
      <ConfirmDialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open) {
            setTarget(null);
            voidMutation.reset();
          }
        }}
        title={t("expenses:voidTitle", {
          category: target?.category ?? "",
          amount: formatMoney(target?.amount ?? 0),
        })}
        description={t("expenses:voidBody")}
        confirmLabel={t("expenses:void")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => target && voidMutation.mutate(target)}
        isLoading={voidMutation.isPending}
        error={voidMutation.error ? ipcErrorMessage(voidMutation.error) : null}
      />
    </>
  );
}
