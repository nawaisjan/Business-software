import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { HandCoins, Printer, Trash2 } from "lucide-react";
import {
  Button,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  StatCard,
  useToast,
  useIsPhone,
  type DataTableSelection,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput, ExpenseList, ExpenseRow } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { DateRangeButton } from "../components/ListToolbar";
import { MoreMenu, PageHeader } from "../components/PageHeader";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "../components/DeleteDialog";
import { BringBackCell, DeletedViewNote, useDeletedColumns, useDeletedView } from "../components/DeletedView";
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
 * total; "Add expense" opens the form. A wrong one is deleted: it goes to ⋯ → Deleted expenses,
 * with who deleted it and why, and can be brought back (plans/research/bills.md "Deleted bills").
 */
export function ExpensesScreen() {
  const { t } = useTranslation(["expenses", "common"]);
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const { branchId } = useBranchView();
  const deletedView = useDeletedView();
  const query = useQuery({
    queryKey: ["expenses", range.start, range.end, branchId, deletedView.on],
    queryFn: () => window.api.listExpenses(range.start, range.end, branchId, { deleted: deletedView.on }),
  });
  const [adding, setAdding] = React.useState(false);
  // Bring back: the form opens filled from the deleted expense.
  const [remaking, setRemaking] = React.useState<ExpenseRow | null>(null);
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
  ];
  // Tick expenses → a printed list of them with their total, or export just those rows.
  const [printing, setPrinting] = React.useState<ExpenseRow[] | null>(null);
  const selection = useDocumentSelection({
    rows: query.data?.rows ?? [],
    getId: (r) => r.id,
    amountOf: (r) => r.amount,
    actions: (ticked) => (
      <>
        <Button size="sm" onClick={() => setPrinting(ticked)}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("common:list.printList")}
        </Button>
        <ExportMenu onExport={(format) => exportList("expenses", columns, ticked, format)} />
      </>
    ),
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
            {!deletedView.on && (
              <ExportMenu
                disabled={!query.data?.rows.length}
                onExport={(format) => query.data && exportList("expenses", columns, query.data.rows, format)}
              />
            )}
            <MoreMenu
              items={[
                deletedView.canSee &&
                  !deletedView.on && { label: t("expenses:deleted.title"), icon: Trash2, onSelect: () => deletedView.show(true) },
              ]}
            />
          </>
        }
        primary={{ label: t("expenses:add"), onClick: () => setAdding(true) }}
        // Phones: on the coloured band.
        summary={!deletedView.on && !!query.data?.rows.length && <ExpenseSummary list={query.data} />}
      />
      {deletedView.on && (
        <DeletedViewNote
          note={t("expenses:deleted.note")}
          backLabel={t("expenses:deleted.back")}
          onBack={() => deletedView.show(false)}
        />
      )}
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
          deletedView.on ? (
            <DeletedExpenses rows={list.rows} onBringBack={setRemaking} />
          ) : list.rows.length === 0 ? (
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
      <AddExpenseModal
        // A fresh form for each Bring back, and an empty one after it.
        key={remaking?.id ?? "new"}
        open={adding || !!remaking}
        from={remaking}
        onClose={() => {
          setAdding(false);
          setRemaking(null);
        }}
      />
    </div>
  );
}

/** ⋯ → Deleted expenses: who deleted each and why; Bring back opens the form filled the same way. */
function DeletedExpenses({ rows, onBringBack }: { rows: ExpenseRow[]; onBringBack: (row: ExpenseRow) => void }) {
  const { t } = useTranslation(["expenses", "common"]);
  const canAdd = useCan("expenses.create");
  const deletedColumns = useDeletedColumns<ExpenseRow>(
    (r) => r.deleted,
    (r) => r.voidedAt,
  );
  return (
    <DataTable<ExpenseRow>
      rows={rows}
      getRowId={(r) => r.id}
      emptyState={
        <EmptyState icon={Trash2} title={t("expenses:deleted.emptyTitle")} description={t("expenses:deleted.emptyDescription")} />
      }
      columns={[
        { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
        { key: "category", header: t("expenses:category"), render: (r) => r.category, mobile: "title" },
        { key: "amount", header: t("expenses:amount"), align: "end", render: (r) => formatMoney(r.amount), mobile: "value" },
        ...deletedColumns,
        {
          key: "actions",
          header: "",
          align: "end",
          render: (r) => (
            <BringBackCell
              madeAgain={r.deleted?.remadeAsId ? t("common:deletedView.madeAgain") : null}
              canBringBack={canAdd}
              onBringBack={() => onBringBack(r)}
            />
          ),
        },
      ]}
    />
  );
}

function AddExpenseModal({ open, from, onClose }: { open: boolean; from?: ExpenseRow | null; onClose: () => void }) {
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
  // Bring back: the deleted expense's details, checked and saved as a new one.
  React.useEffect(() => {
    if (!open || !from) return;
    setAmount(String(from.amount / 100));
    setCategory(from.category);
    setAccountId(from.accountId ?? "");
    setDate(dateInputValue(from.date));
    setParty(from.partyId ? { id: from.partyId, name: from.partyName ?? "" } : null);
    setNote(from.note ?? "");
  }, [open, from]);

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
        remadeFromId: from?.id,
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
      description={from ? t("expenses:deleted.remaking") : undefined}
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
      <Stat tile label={t("summary.entries")} value={list.rows.length} />
      <Stat tile label={t("summary.topCategory")} value={top ? top.category : "—"} detail={top && formatMoney(top.total)} />
    </StatCard>
  );
}

function ExpenseTable({ rows, total, selection }: { rows: ExpenseRow[]; total: number; selection: DataTableSelection }) {
  const { t } = useTranslation(["expenses", "common"]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const canVoid = useCan("expenses.void");
  const deletedView = useDeletedView();
  const [target, setTarget] = React.useState<ExpenseRow | null>(null);
  const voidMutation = useMutation({
    mutationFn: ({ row, why }: { row: ExpenseRow; why: DeleteReasonInput }) => window.api.voidExpense(row.id, why),
    onSuccess: (_v, { row }) => {
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast.success(
        t("expenses:deleted.done", { category: row.category, amount: formatMoney(row.amount) }),
        deletedView.canSee
          ? {
              description: t("expenses:deleted.toastHint"),
              action: { label: t("common:deletedView.open"), onClick: () => deletedView.show(true) },
            }
          : undefined,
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
              <span className="flex flex-col">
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
            render: (r) => formatMoney(r.amount),
          },
          {
            key: "actions",
            header: "",
            align: "end",
            render: (r) =>
              canVoid ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTarget(r);
                  }}
                  aria-label={t("expenses:deleted.deleteFor", { category: r.category, amount: formatMoney(r.amount) })}
                  className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null,
          },
        ]}
      />
      <DeleteDialog
        open={!!target}
        title={t("expenses:deleted.deleteTitle", { category: target?.category ?? "", amount: formatMoney(target?.amount ?? 0) })}
        changes={
          target
            ? [
                t("expenses:deleted.moneyBack", { amount: formatMoney(target.amount), account: target.accountName ?? "" }),
                t("expenses:deleted.notCounted"),
              ]
            : []
        }
        reasons={ENTRY_DELETE_REASONS}
        isLoading={voidMutation.isPending}
        error={voidMutation.error ? ipcErrorMessage(voidMutation.error) : null}
        onConfirm={(why) => target && voidMutation.mutate({ row: target, why })}
        onClose={() => {
          setTarget(null);
          voidMutation.reset();
        }}
      />
    </>
  );
}
