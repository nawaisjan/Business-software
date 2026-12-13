import * as React from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Users,
  Search,
  ArrowDownCircle,
  ArrowUpCircle,
  FileText,
  Pencil,
  Trash2,
  Upload,
  FileCheck2,
  ChevronRight,
  Phone,
  MapPin,
  MessageCircle,
  BellOff,
  Bell,
  RotateCcw,
  FileSpreadsheet,
  type LucideIcon,
} from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  Button,
  Input,
  Select,
  Modal,
  Drawer,
  EmptyState,
  DataTable,
  Skeleton,
  SkeletonList,
  SkeletonRows,
  useToast,
  cn,
  useIsPhone,
  AmountDisplay,
  AmountKeys,
  useAmountPad,
  SelectionBar,
  TickBox,
  useHoldToTick,
  useTicking,
  type DataTableSelection,
} from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees, type PartyType } from "@business-suite/types";
import type { DeletedPartyPayment, DeleteReasonInput, PartyWithBalance, PartyStatementRow, OpenBill } from "@business-suite/core";
import { dateInputValue, formatDateLabel, parseDateInputStart } from "../lib/date-range";
import { numberField } from "../lib/form-number";
import { partyPath, type PartyPage } from "../lib/party-path";
import { useSearchParamAction } from "../lib/use-search-param-action";
import { useCan } from "../lib/use-can";
import { ipcErrorMessage } from "../lib/errors";
import { invalidateBusinessData } from "../lib/invalidate";
import { useErrorToast } from "../lib/use-error-toast";
import { useUndoAction } from "../lib/use-undo-action";
import { QueryView } from "../components/QueryStates";
import { csvMoney } from "../lib/csv";
import { ToggleGroup } from "../components/ToggleGroup";
import { AreaFilter, useAreaFilter } from "../components/AreaFilter";
import { ExportMenu } from "../components/ExportMenu";
import { MoreMenu, PageHeader } from "../components/PageHeader";
import { SearchBox } from "../components/ListToolbar";
import { downloadTable, type TableFormat } from "../lib/spreadsheet";
import { PhoneActionBar } from "../components/PhoneActionBar";
import { useOpenParam } from "../lib/use-open-param";
import { PartyFormModal } from "../components/PartyFormModal";
import { PartyCreditPanel } from "../components/PartyCreditPanel";
import { ChequeTable } from "./ChequesScreen";
import { PurchaseDetailDrawer, SaleDetailDrawer } from "../components/DocumentDrawers";
import { ledgerTypeLabel } from "../lib/ledger-labels";
import { NameAvatar } from "../components/NameAvatar";
import { DeletePartiesDialog, SetPartiesAreaModal } from "../components/PartyBulkDialogs";
import { ReminderQueue } from "../components/ReminderQueue";
import type { ReminderFor } from "../components/PaymentReminder";
import { ChooseBills, choiceToLinks, useOpenBills, type BillChoice } from "./parties/ChooseBills";
import { DeletedPaymentsButton } from "./parties/DeletedPayments";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "../components/DeleteDialog";

// A practical "no upper bound" sentinel — the Khata ledger always shows full history,
// not a date-range slice the way the Reports tab's Party Statement does.
const LEDGER_START = 0;
const LEDGER_END = Date.UTC(2100, 0, 1);

/** A You Gave / You Got payment, with the settlement discount posted alongside it (paisa, 0 = none). */
type PaymentEntry = PartyStatementRow & { discount: number };

interface LedgerRowsProps {
  rows: PartyStatementRow[];
  onSelectPayment: (row: PaymentEntry) => void;
  onSelectSale: (saleId: string) => void;
  onSelectPurchase: (purchaseId: string) => void;
}

function PartyLedgerTable({ rows, onSelectPayment, onSelectSale, onSelectPurchase }: LedgerRowsProps) {
  const { t } = useTranslation(["parties", "common"]);

  const byId = new Map(rows.map((r) => [r.id, r]));
  // A settlement discount belongs to its payment (refId): it opens, and is edited with, that payment.
  const discountOf = new Map(
    rows.filter((r) => r.refType === "settlement_discount" && r.refId).map((r) => [r.refId!, Math.abs(r.amountDelta)]),
  );
  const paymentOf = (r: PartyStatementRow) => {
    const payment = r.refType === "settlement_discount" && r.refId ? byId.get(r.refId) : r;
    return payment?.refType === "payment" ? payment : null;
  };
  const isPhone = useIsPhone();
  const canOpen = (r: PartyStatementRow) => !!paymentOf(r) || r.refType === "sale" || r.refType === "purchase";
  const open = (r: PartyStatementRow) => {
    const payment = paymentOf(r);
    if (payment)
      onSelectPayment({
        ...payment,
        discount: discountOf.get(payment.id) ?? 0,
      });
    else if (r.refType === "sale" && r.refId) onSelectSale(r.refId);
    else if (r.refType === "purchase" && r.refId) onSelectPurchase(r.refId);
  };
  // Deleted and edited payments leave the khata with their undo rows (core getPartyStatement).
  const typeLabel = (r: PartyStatementRow) => ledgerTypeLabel(t, r);

  if (rows.length === 0) {
    return (
      <EmptyState icon={FileText} title={t("parties:ledger.emptyTitle")} description={t("parties:ledger.emptyDescription")} />
    );
  }

  // Phones: khata apps' two money columns, "You gave" in red and "You got" in green.
  if (isPhone) {
    const grid = "grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem]";
    return (
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <div className={cn(grid, "bg-neutral-50 text-caption font-medium text-neutral-500")}>
          <span className="px-4 py-2">{t("parties:ledger.entries")}</span>
          <span className="px-3 py-2 text-end">{t("parties:youGave")}</span>
          <span className="px-3 py-2 text-end">{t("parties:youGot")}</span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.id} className="border-t border-neutral-100">
              <button
                type="button"
                disabled={!canOpen(r)}
                onClick={() => open(r)}
                className={cn(grid, "w-full text-start enabled:active:bg-neutral-50")}
              >
                <span className="flex min-w-0 flex-col items-start gap-0.5 px-4 py-3">
                  <span className="flex max-w-full items-center gap-1.5 truncate text-body text-neutral-900">{typeLabel(r)}</span>
                  <span className="text-caption text-neutral-500">{formatDateLabel(r.date)}</span>
                  <span className="rounded bg-neutral-100 px-1.5 text-micro tabular-nums text-neutral-600">
                    {t("parties:ledger.balanceShort", { amount: formatMoney(Math.abs(r.runningBalance)) })}
                  </span>
                </span>
                <span className="flex items-center justify-end bg-danger-50/50 px-3 text-body font-medium tabular-nums text-danger-600">
                  {r.amountDelta > 0 && formatMoney(r.amountDelta)}
                </span>
                <span className="flex items-center justify-end px-3 text-body font-medium tabular-nums text-success-600">
                  {r.amountDelta < 0 && formatMoney(-r.amountDelta)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <DataTable<PartyStatementRow>
      rows={rows}
      getRowId={(r) => r.id}
      isRowClickable={canOpen}
      onRowClick={open}
      columns={[
        {
          key: "date",
          header: t("common:date"),
          render: (r) => formatDateLabel(r.date),
        },
        {
          key: "type",
          mobile: "title",
          header: t("parties:ledger.type"),
          render: (r) => <span className="inline-flex items-center gap-1.5">{typeLabel(r)}</span>,
        },
        {
          key: "youGave",
          mobile: "value",
          header: t("parties:youGave"),
          align: "end",
          render: (r) =>
            r.amountDelta > 0 ? <span className="font-medium text-danger-600">{formatMoney(r.amountDelta)}</span> : null,
        },
        {
          key: "youGot",
          mobile: "value",
          header: t("parties:youGot"),
          align: "end",
          render: (r) =>
            r.amountDelta < 0 ? (
              <span className="font-medium text-success-600">{formatMoney(Math.abs(r.amountDelta))}</span>
            ) : null,
        },
        {
          key: "balance",
          mobile: "labelled",
          header: t("parties:ledger.balance"),
          align: "end",
          render: (r) => formatMoney(Math.abs(r.runningBalance)),
        },
      ]}
    />
  );
}

interface PaymentFormValues {
  amount: number;
  accountId: string;
  notes?: string;
  /** Rupees knocked off on settlement; only for those allowed to give discounts. */
  discount?: number;
  chequeNumber?: string;
  bank?: string;
  /** "YYYY-MM-DD" from the date input. */
  chequeDate?: string;
}

type PaidBy = "account" | "cheque";

/** Amount, then either the account and an optional settlement discount, or the cheque's details; then a note. */
function PaymentFields({
  form,
  paidBy,
  direction,
  withAmount = true,
  bills,
  choice,
  onChoice,
}: {
  form: ReturnType<typeof useForm<PaymentFormValues>>;
  paidBy: PaidBy;
  direction: "in" | "out";
  /** False when the amount has its own keypad box (phones). */
  withAmount?: boolean;
  /** The party's open bills, for "Choose bills". */
  bills: OpenBill[];
  choice: BillChoice;
  onChoice: (next: BillChoice) => void;
}) {
  const { t } = useTranslation(["parties", "cheques", "common"]);
  const canDiscount = useCan("sales.discount");
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });
  return (
    <>
      {withAmount && (
        <Input
          label={t("parties:paymentModal.amount")}
          type="number"
          min={0.01}
          step="0.01"
          required
          {...register("amount", { ...numberField, required: true, min: 0.01 })}
          error={errors.amount?.message}
        />
      )}
      {paidBy === "account" ? (
        <>
          <Select
            label={t("parties:paymentModal.account")}
            required
            value={watch("accountId")}
            onValueChange={(value) => setValue("accountId", value)}
            options={accounts.map((a) => ({ value: a.id, label: a.name }))}
          />
          {canDiscount && (
            <Input
              label={t("parties:paymentModal.discount")}
              type="number"
              min={0}
              step="0.01"
              hint={t(direction === "in" ? "parties:paymentModal.discountHintIn" : "parties:paymentModal.discountHintOut")}
              {...register("discount", numberField)}
              error={errors.discount?.message}
            />
          )}
          <ChooseBills
            bills={bills}
            amount={toPaisa((Number(watch("amount")) || 0) + (Number(watch("discount")) || 0))}
            value={choice}
            onChange={onChoice}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t("cheques:number")}
              required
              maxLength={30}
              {...register("chequeNumber", {
                required: t("cheques:numberRequired"),
              })}
              error={errors.chequeNumber?.message}
            />
            <Input
              label={t("cheques:bank")}
              required
              maxLength={60}
              placeholder={t("cheques:bankPlaceholder")}
              {...register("bank", { required: t("cheques:bankRequired") })}
              error={errors.bank?.message}
            />
          </div>
          <Input
            type="date"
            label={t("cheques:chequeDate")}
            required
            hint={t("cheques:chequeDateHint")}
            {...register("chequeDate", { required: true })}
          />
        </>
      )}
      <Input label={t("common:notes")} {...register("notes")} />
    </>
  );
}

function PaymentModal({
  direction,
  party,
  from,
  onClose,
}: {
  direction: "in" | "out" | null;
  party: PartyWithBalance | null;
  /** Bring back: starts filled from this deleted payment, saved as a new one linked to it. */
  from?: DeletedPartyPayment | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["parties", "cheques", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const undoAction = useUndoAction();
  // Undo deletes the payment (a reversal row), so it's offered only to those allowed to correct payments.
  const canCorrectPayments = useCan("parties.correctPayments");
  const [paidBy, setPaidBy] = React.useState<PaidBy>("account");
  const [choice, setChoice] = React.useState<BillChoice>(null);
  const { bills } = useOpenBills(direction ? (party?.id ?? null) : null, direction ?? "in");

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });

  const form = useForm<PaymentFormValues>({ defaultValues: { accountId: "" } });
  const { handleSubmit, reset } = form;
  // Phones: the amount is typed on a calculator keypad (khata apps), which steps aside for other fields.
  const isPhone = useIsPhone();
  const pad = useAmountPad((amount) => form.setValue("amount", amount as number, { shouldValidate: form.formState.isSubmitted }));
  const [keysShown, setKeysShown] = React.useState(true);

  // Every opening starts clean: a discount or cheque from the last payment must never carry over.
  React.useEffect(() => {
    if (!direction) return;
    setPaidBy("account");
    setChoice(null);
    pad.clear();
    setKeysShown(true);
    const amount = from ? toRupees(Math.abs(from.amountDelta)) : undefined;
    reset({
      amount,
      accountId: (from?.accountId && accounts.some((a) => a.id === from.accountId) ? from.accountId : accounts[0]?.id) ?? "",
      discount: from?.discount ? toRupees(from.discount) : undefined,
      notes: from?.note ?? "",
      chequeNumber: "",
      bank: "",
      chequeDate: dateInputValue(Date.now()),
    });
    // The keypad's amount has no input of its own: register it (again after each reset) so it's checked.
    if (isPhone) form.register("amount", { required: true, min: 0.01 });
    if (isPhone && amount) pad.set(amount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction, accounts.length, isPhone, from?.id]);

  const close = onClose;

  const mutation = useMutation({
    mutationFn: async (values: PaymentFormValues) => {
      if (paidBy === "cheque") {
        const cheque = await window.api.recordCheque({
          partyId: party!.id,
          direction: direction!,
          number: values.chequeNumber ?? "",
          bank: values.bank ?? "",
          amount: values.amount,
          chequeDate: parseDateInputStart(values.chequeDate ?? "") ?? Date.now(),
          note: values.notes,
        });
        return { kind: "cheque" as const, amount: formatMoney(cheque.amount) };
      }
      const entry = await window.api.recordPartyPayment({
        partyId: party!.id,
        accountId: values.accountId,
        direction: direction!,
        amount: values.amount,
        discount: values.discount || undefined,
        notes: values.notes,
        date: Date.now(),
        links: choiceToLinks(choice),
        remadeFromId: from?.id,
      });
      return {
        kind: "payment" as const,
        entry,
        amount: formatMoney(Math.abs(entry.amountDelta)),
      };
    },
    onSuccess: (saved) => {
      invalidateBusinessData(queryClient);
      const name = party?.name ?? "";
      if (saved.kind === "cheque") {
        void queryClient.invalidateQueries({ queryKey: ["cheques"] });
        toast.success(
          t(direction === "in" ? "cheques:toast.recordedIn" : "cheques:toast.recordedOut", { amount: saved.amount, name }),
          {
            description: t("cheques:toast.recordedHint"),
          },
        );
      } else {
        toast.success(
          t(direction === "in" ? "parties:toast.paymentIn" : "parties:toast.paymentOut", { amount: saved.amount, name }),
          canCorrectPayments
            ? {
                action: undoAction(
                  // Undo straight after saving: it was a mistake.
                  () => window.api.deletePartyPayment(saved.entry.id, { reason: "mistake" }),
                  t("parties:toast.paymentUndone", {
                    amount: saved.amount,
                    name,
                  }),
                ),
              }
            : undefined,
        );
      }
      close();
    },
    onError: (e) => showError(e),
  });
  const submit = handleSubmit((v) => mutation.mutate(v));

  return (
    <Modal
      open={direction !== null && party !== null}
      onOpenChange={(open) => !open && close()}
      tone={direction === "in" ? "success" : "danger"}
      description={from ? t("parties:deletedPayments.remaking") : undefined}
      title={
        isPhone
          ? t(direction === "in" ? "parties:paymentModal.titleIn" : "parties:paymentModal.titleOut", {
              amount: formatMoney(toPaisa(pad.total ?? 0)),
              name: party?.name ?? "",
            })
          : direction === "in"
            ? t("parties:youGot")
            : t("parties:youGave")
      }
      footer={
        <>
          <Button variant="outline" onClick={close} className="max-md:hidden">
            {t("common:cancel")}
          </Button>
          <Button
            variant={isPhone ? (direction === "in" ? "success" : "destructive") : "primary"}
            onClick={submit}
            isLoading={mutation.isPending}
          >
            {paidBy === "cheque" ? t("cheques:recordCheque") : t("common:save")}
          </Button>
        </>
      }
      phoneBottom={isPhone && keysShown ? <AmountKeys pad={pad} /> : undefined}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={submit}
        // Typing in another field brings up the phone's keyboard: the keypad steps aside.
        onFocusCapture={(e) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) setKeysShown(false);
        }}
      >
        {isPhone && (
          <AmountDisplay
            pad={pad}
            label={t("parties:paymentModal.amount")}
            error={form.formState.errors.amount ? t("parties:paymentModal.amountRequired") : undefined}
            active={keysShown}
            onActivate={() => {
              (document.activeElement as HTMLElement | null)?.blur();
              setKeysShown(true);
            }}
          />
        )}
        <ToggleGroup
          label={t("parties:paymentModal.paidBy")}
          value={paidBy}
          onChange={setPaidBy}
          options={[
            { value: "account", label: t("parties:paymentModal.cashOrBank") },
            { value: "cheque", label: t("parties:paymentModal.cheque") },
          ]}
        />
        {paidBy === "cheque" && <p className="text-caption text-neutral-500">{t("cheques:waitsHint")}</p>}
        <PaymentFields
          form={form}
          paidBy={paidBy}
          direction={direction ?? "in"}
          withAmount={!isPhone}
          bills={bills}
          choice={choice}
          onChoice={(next) => {
            // Opening the bill list on a phone: the keypad steps aside so the bills show.
            if (next && !choice) setKeysShown(false);
            setChoice(next);
          }}
        />
      </form>
    </Modal>
  );
}

function EditPaymentDrawer({
  entry,
  partyId,
  partyName,
  onClose,
}: {
  entry: PaymentEntry | null;
  partyId: string | null;
  partyName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });

  const direction: "in" | "out" = (entry?.amountDelta ?? 0) < 0 ? "in" : "out";

  const form = useForm<PaymentFormValues>({ defaultValues: { accountId: "" } });
  const { handleSubmit, reset } = form;

  // The bills as they'd be without this payment; starts from the bills it's linked to now.
  const { bills, isSuccess: billsLoaded } = useOpenBills(entry ? partyId : null, direction, entry?.id);
  const [choice, setChoice] = React.useState<BillChoice>(null);
  const choiceFor = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!entry || !billsLoaded || choiceFor.current === entry.id) return;
    choiceFor.current = entry.id;
    const linked = bills.filter((b) => b.linked > 0);
    setChoice(linked.length ? Object.fromEntries(linked.map((b) => [b.id, b.linked])) : null);
  }, [entry, billsLoaded, bills]);

  React.useEffect(() => {
    if (entry) {
      // Start from the payment's real account and note — never silently switch accounts.
      const accountStillExists = accounts.some((a) => a.id === entry.accountId);
      reset({
        amount: toRupees(Math.abs(entry.amountDelta)),
        accountId: accountStillExists ? entry.accountId! : (accounts[0]?.id ?? ""),
        notes: entry.note ?? "",
        discount: entry.discount ? toRupees(entry.discount) : undefined,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id, accounts.length]);

  const editMutation = useMutation({
    mutationFn: (values: PaymentFormValues) =>
      window.api.editPartyPayment({
        entryId: entry!.id,
        partyId: partyId!,
        accountId: values.accountId,
        direction,
        amount: values.amount,
        discount: values.discount || undefined,
        notes: values.notes,
        // Keep the payment on its original day; editing amount/account/note must not move it.
        date: entry!.date,
        links: choiceToLinks(choice),
      }),
    onSuccess: () => {
      invalidateBusinessData(queryClient);
      toast.success(t("parties:toast.paymentUpdated"));
      onClose();
    },
    onError: (e) => showError(e),
  });

  const amountLabel = formatMoney(Math.abs(entry?.amountDelta ?? 0));
  const deleteMutation = useMutation({
    mutationFn: (why: DeleteReasonInput) => window.api.deletePartyPayment(entry!.id, why),
    onSuccess: () => {
      invalidateBusinessData(queryClient);
      toast.success(
        t("parties:toast.paymentDeleted", {
          amount: amountLabel,
          name: partyName,
        }),
      );
      closeDeleteConfirm();
      onClose();
    },
  });
  function closeDeleteConfirm() {
    setConfirmingDelete(false);
    deleteMutation.reset();
  }

  return (
    <>
      <Drawer
        open={entry !== null}
        onOpenChange={(open) => !open && onClose()}
        title={t("parties:editPayment.title")}
        footer={
          <>
            <Button
              variant="outline"
              className="me-auto border-danger-300 text-danger-700 hover:bg-danger-50"
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t("parties:editPayment.delete")}
            </Button>
            <Button variant="outline" onClick={onClose}>
              {t("common:cancel")}
            </Button>
            <Button onClick={handleSubmit((v) => editMutation.mutate(v))} isLoading={editMutation.isPending}>
              {t("common:save")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => editMutation.mutate(v))}>
          <PaymentFields form={form} paidBy="account" direction={direction} bills={bills} choice={choice} onChoice={setChoice} />
        </form>
      </Drawer>
      <DeleteDialog
        open={confirmingDelete}
        title={t(direction === "in" ? "parties:editPayment.deleteConfirmTitleIn" : "parties:editPayment.deleteConfirmTitleOut", {
          amount: amountLabel,
          name: partyName,
        })}
        changes={[
          t(direction === "in" ? "parties:deletePayment.moneyOut" : "parties:deletePayment.moneyIn", {
            amount: amountLabel,
            account: accounts.find((a) => a.id === entry?.accountId)?.name ?? "",
          }),
          t("parties:deletePayment.khataBack", { name: partyName }),
          ...(entry?.discount ? [t("parties:deletePayment.discountToo", { amount: formatMoney(entry.discount) })] : []),
        ]}
        reasons={ENTRY_DELETE_REASONS}
        isLoading={deleteMutation.isPending}
        error={deleteMutation.error ? ipcErrorMessage(deleteMutation.error) : null}
        onConfirm={(why) => deleteMutation.mutate(why)}
        onClose={closeDeleteConfirm}
      />
    </>
  );
}

/** The open party's header, payment buttons and full khata history. */
function PartyDetail({
  party,
  onPayment,
  onEdit,
  onBringBack,
  onSelectPayment,
  onSelectSale,
  onSelectPurchase,
}: {
  party: PartyWithBalance;
  onPayment: (direction: "in" | "out") => void;
  onEdit: () => void;
  /** Bring back a deleted You gave / You got. */
  onBringBack: (payment: DeletedPartyPayment) => void;
} & Omit<LedgerRowsProps, "rows">) {
  const { t } = useTranslation("parties");
  const canEdit = useCan("parties.manage");
  const canPay = useCan("parties.payments");
  const navigate = useNavigate();
  // Cheques still in play (waiting or bounced); cleared ones are already khata entries.
  const chequesQuery = useQuery({
    queryKey: ["cheques", "party", party.id],
    queryFn: () => window.api.listCheques({ partyId: party.id }),
  });
  const openCheques = (chequesQuery.data ?? []).filter((c) => c.status === "pending" || c.status === "bounced");
  const ledgerQuery = useQuery({
    queryKey: ["parties", "ledger", party.id],
    queryFn: () => window.api.getPartyStatement(party.id, LEDGER_START, LEDGER_END),
  });

  return (
    <div className="flex flex-col gap-4">
      {/* Phones: the name is the page title, the balance and these details are on the card over the band. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-neutral-200 pb-4 max-md:hidden">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-headline text-neutral-900">
            {party.name}
            {canEdit && (
              <button
                type="button"
                onClick={onEdit}
                aria-label={t("editParty", { name: party.name })}
                className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </h2>
          <p className="text-caption text-neutral-500">
            {[t(`parties:form.${party.type}`), party.phone, party.address, party.area].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="sm:text-end">
          <p className="text-caption text-neutral-500">
            {party.balance === 0 ? t("settled") : party.balance > 0 ? t("youWillGet") : t("youWillGive")}
          </p>
          <p
            className={cn(
              "whitespace-nowrap text-headline font-semibold tabular-nums",
              party.balance === 0 ? "text-neutral-900" : party.balance > 0 ? "text-success-600" : "text-danger-600",
            )}
          >
            {formatMoney(Math.abs(party.balance))}
          </p>
        </div>
      </div>

      {(party.type !== "supplier" || party.balance > 0) && <PartyCreditPanel party={party} />}

      <div className="flex flex-wrap gap-2 max-md:hidden">
        {canPay && <GaveGotButtons onPayment={onPayment} />}
        <Button variant="outline" onClick={() => navigate(`/parties/${party.id}/statement`)}>
          <FileText className="h-4 w-4" aria-hidden="true" />
          {t("statement.open")}
        </Button>
      </div>

      {openCheques.length > 0 && (
        <div>
          <h3 className="mb-2 text-body font-semibold text-neutral-900">{t("chequesTitle")}</h3>
          <ChequeTable cheques={openCheques} showParty={false} />
        </div>
      )}

      <div>
        <h3 className="mb-2 text-body font-semibold text-neutral-900">{t("ledger.title")}</h3>
        <QueryView query={ledgerQuery} compact loading={<SkeletonRows rows={5} columns={5} />}>
          {(ledger) => (
            <PartyLedgerTable
              rows={ledger.rows}
              onSelectPayment={onSelectPayment}
              onSelectSale={onSelectSale}
              onSelectPurchase={onSelectPurchase}
            />
          )}
        </QueryView>
        <DeletedPaymentsButton partyId={party.id} onBringBack={onBringBack} />
      </div>

      {/* Phones: the two khata buttons stay under the thumb (Khatabook, OkCredit), over the page's bottom edge. */}
      {canPay && (
        <PhoneActionBar className="grid grid-cols-2">
          <GaveGotButtons onPayment={onPayment} className="h-12 rounded-full text-body font-semibold" />
        </PhoneActionBar>
      )}
    </div>
  );
}

/** Red "You gave" and green "You got": money out to, or in from, this party. */
function GaveGotButtons({ onPayment, className }: { onPayment: (direction: "in" | "out") => void; className?: string }) {
  const { t } = useTranslation("parties");
  return (
    <>
      <Button variant="destructive" className={className} onClick={() => onPayment("out")}>
        <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
        {t("youGave")}
      </Button>
      <Button variant="success" className={className} onClick={() => onPayment("in")}>
        <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
        {t("youGot")}
      </Button>
    </>
  );
}

/** The khata's headline: what you'll give and what you'll get, across the list. */
function KhataTotals({ give, get }: { give: number; get: number }) {
  const { t } = useTranslation("parties");
  const half = "px-3 py-2.5 max-md:px-4 max-md:py-3.5";
  const amount = "text-body font-semibold tabular-nums max-md:text-[1.25rem]";
  return (
    <div className="grid grid-cols-2 divide-x divide-neutral-200 rounded-lg border border-neutral-200 bg-white shadow-sm max-md:rounded-2xl max-md:border-0 max-md:shadow-overlay rtl:divide-x-reverse">
      <div className={half}>
        <p className="text-caption text-neutral-500">{t("youWillGive")}</p>
        <p className={cn(amount, "text-danger-600")}>{formatMoney(give)}</p>
      </div>
      <div className={half}>
        <p className="text-caption text-neutral-500">{t("youWillGet")}</p>
        <p className={cn(amount, "text-success-600")}>{formatMoney(get)}</p>
      </div>
    </div>
  );
}

/** Phones: a party's balance and quick actions, on the card over the coloured band. */
function PartyBalanceCard({ party, onEdit }: { party: PartyWithBalance; onEdit: () => void }) {
  const { t } = useTranslation(["parties", "common"]);
  const canEdit = useCan("parties.manage");
  const navigate = useNavigate();
  const details = [t(`parties:form.${party.type}`), party.phone, party.area].filter(Boolean).join(" · ");
  return (
    <div className="rounded-2xl bg-white p-4 shadow-overlay">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-caption text-neutral-500">
            {party.balance === 0 ? t("parties:settled") : party.balance > 0 ? t("parties:youWillGet") : t("parties:youWillGive")}
          </p>
          <p
            className={cn(
              "text-[1.75rem] font-semibold leading-tight tabular-nums",
              party.balance === 0 ? "text-neutral-900" : party.balance > 0 ? "text-success-600" : "text-danger-600",
            )}
          >
            {formatMoney(Math.abs(party.balance))}
          </p>
          <p className="mt-0.5 truncate text-caption text-neutral-500">{details}</p>
        </div>
        <NameAvatar name={party.name} className="h-12 w-12 text-body" />
      </div>
      <div className="mt-3 flex justify-around border-t border-neutral-100 pt-3">
        <CardTile
          icon={FileText}
          label={t("parties:statement.open")}
          onClick={() => navigate(`/parties/${party.id}/statement`)}
        />
        {party.phone && <CardTile icon={Phone} label={t("parties:call")} href={`tel:${party.phone}`} />}
        {canEdit && <CardTile icon={Pencil} label={t("common:edit")} onClick={onEdit} />}
      </div>
    </div>
  );
}

function CardTile({
  icon: Icon,
  label,
  onClick,
  href,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  href?: string;
}) {
  const body = (
    <>
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-50 text-accent-700">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      {label}
    </>
  );
  const className =
    "flex min-w-[4.5rem] flex-col items-center gap-1 rounded-xl px-2 py-1 text-caption font-medium text-neutral-700 active:bg-neutral-50";
  return href ? (
    <a href={href} className={className}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
}

/**
 * The left-hand party list; balances are green when they owe us, red when we owe them. With `selection`,
 * a tick box per row (phones: press and hold to start ticking), and the bar on top while some are ticked.
 */
function PartyList({
  parties,
  selectedPartyId,
  onSelect,
  selection,
}: {
  parties: PartyWithBalance[];
  selectedPartyId: string | null;
  onSelect: (id: string) => void;
  selection?: DataTableSelection;
}) {
  const { t } = useTranslation("parties");
  const isPhone = useIsPhone();
  const tick = useTicking(parties, (p) => p.id, selection);
  const hold = useHoldToTick((index) => tick.toggle(index, false));
  const ticking = !!selection && selection.selected.size > 0;
  return (
    <div className="flex-1 rounded-lg border border-neutral-200 bg-white shadow-sm max-md:rounded-2xl md:overflow-y-auto">
      {ticking && (
        <div className="sticky top-0 z-10 flex overflow-hidden rounded-t-[inherit] border-b border-neutral-100 bg-white">
          <SelectionBar selection={selection} tick={tick} />
        </div>
      )}
      {parties.map((party, index) => {
        const ticked = !!selection?.selected.has(party.id);
        return (
          <div
            key={party.id}
            className={cn(
              "flex items-center border-b border-neutral-100 transition-colors last:rounded-b-[inherit] last:border-0 hover:bg-neutral-50",
              (selectedPartyId === party.id || ticked) && "bg-accent-50 hover:bg-accent-50",
            )}
          >
            {selection && (!isPhone || ticking) && (
              <span className="flex shrink-0 items-center ps-4">
                <TickBox
                  state={ticked ? "on" : "off"}
                  label={t("bulk.selectRow", { name: party.name })}
                  onChange={(shift) => tick.toggle(index, shift)}
                />
              </span>
            )}
            <button
              type="button"
              {...(selection && isPhone && hold.handlers(index))}
              onClick={() => {
                if (hold.consumeHold()) return;
                // Phones: while ticking, a tap ticks instead of opening.
                if (isPhone && ticking) tick.toggle(index, false);
                else onSelect(party.id);
              }}
              className={cn(
                "flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-start max-md:py-3.5",
                selection && "select-none",
              )}
            >
              <NameAvatar name={party.name} className="md:hidden" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-body font-medium text-neutral-900">{party.name}</div>
                <div className="truncate text-caption text-neutral-500">
                  {[party.phone, party.area].filter(Boolean).join(" · ") || "—"}
                </div>
              </div>
              <div className="shrink-0 text-end">
                <span
                  className={cn(
                    "text-body font-medium tabular-nums max-md:font-semibold",
                    party.balance === 0 ? "text-neutral-400" : party.balance > 0 ? "text-success-600" : "text-danger-600",
                  )}
                >
                  {formatMoney(Math.abs(party.balance))}
                </span>
                {/* Phones: which way it goes, under the amount (khata apps). */}
                {party.balance !== 0 && (
                  <span className="block text-micro text-neutral-500 md:hidden">
                    {party.balance > 0 ? t("youWillGet") : t("youWillGive")}
                  </span>
                )}
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
}

const PARTY_LIST_SKELETON = <SkeletonList rows={6} className="rounded-lg border border-neutral-200 bg-white shadow-sm" />;

/** The khata list as Excel/CSV: who, how to reach them, balance (+ = they owe you), credit terms. */
function useExportParties() {
  const { t } = useTranslation(["parties", "common"]);
  return (parties: PartyWithBalance[], format: TableFormat) =>
    downloadTable(
      "khata",
      [
        {
          header: t("parties:import.fields.name"),
          get: (p: PartyWithBalance) => p.name,
        },
        {
          header: t("parties:import.fields.type"),
          get: (p: PartyWithBalance) => t(`parties:form.${p.type}`),
        },
        {
          header: t("parties:import.fields.phone"),
          get: (p: PartyWithBalance) => p.phone ?? "",
        },
        {
          header: t("parties:import.fields.address"),
          get: (p: PartyWithBalance) => p.address ?? "",
        },
        {
          header: t("parties:import.fields.taxId"),
          get: (p: PartyWithBalance) => p.taxId ?? "",
        },
        {
          header: t("parties:import.fields.strn"),
          get: (p: PartyWithBalance) => p.strn ?? "",
        },
        {
          header: t("parties:import.fields.province"),
          // In English whatever the screen language, so the file imports back.
          get: (p: PartyWithBalance) => (p.province ? t(`common:provinces.${p.province}`, { lng: "en" }) : ""),
        },
        {
          header: t("parties:import.fields.area"),
          get: (p: PartyWithBalance) => p.area ?? "",
        },
        {
          header: t("parties:exportBalance"),
          get: (p: PartyWithBalance) => csvMoney(p.balance),
        },
        {
          header: t("parties:import.fields.creditLimit"),
          get: (p: PartyWithBalance) => csvMoney(p.creditLimit),
        },
        {
          header: t("parties:import.fields.creditDays"),
          get: (p: PartyWithBalance) => p.creditDays ?? "",
        },
      ],
      parties,
      format,
    );
}

const onPage = (page: PartyPage) => (p: { type: PartyType }) => p.type === page || p.type === "both";

/** Old address /parties(?party=id): opens the right page for the party. */
export function PartiesRedirect() {
  const [params] = useSearchParams();
  const partyId = params.get("party");
  const { data } = useQuery({
    queryKey: ["parties", ""],
    queryFn: () => window.api.listParties(undefined),
    enabled: !!partyId,
  });
  if (!partyId) return <Navigate to="/customers" replace />;
  if (!data) return null;
  return <Navigate to={partyPath(data.find((p) => p.id === partyId)?.type ?? "customer", partyId)} replace />;
}

export function PartiesScreen({ page }: { page: PartyPage }) {
  const { t } = useTranslation(["parties", "common"]);
  const k = (key: string, options?: Record<string, unknown>) => t(`parties:pages.${page}.${key}`, options);
  const [search, setSearch] = React.useState("");
  const [modalOpen, setModalOpen] = React.useState(false);
  const canManage = useCan("parties.manage");
  const exportParties = useExportParties();
  const navigate = useNavigate();
  const [editingParty, setEditingParty] = React.useState<PartyWithBalance | null>(null);
  const isPhone = useIsPhone();
  const opened = useOpenParam("party");
  const selectedPartyId = opened.openId;
  const selectParty = opened.open;
  const closeParty = opened.close;
  // Opened from "Add customer" (command palette, the phone's "+"): /customers?new=1
  useSearchParamAction("new", () => {
    if (canManage) setModalOpen(true);
  });
  const [paymentDirection, setPaymentDirection] = React.useState<"in" | "out" | null>(null);
  // Bring back: the payment form opens filled from a deleted You gave / You got.
  const [remakingPayment, setRemakingPayment] = React.useState<DeletedPartyPayment | null>(null);
  // "You got" / "You gave" from the phone's "+": first pick who (/customers?pay=in|out).
  const [picking, setPicking] = React.useState<"in" | "out" | null>(null);
  useSearchParamAction("pay", (direction) => {
    if (direction === "in" || direction === "out") setPicking(direction);
  });
  const pick = (id: string) => {
    selectParty(id);
    if (picking) setPaymentDirection(picking);
    setPicking(null);
  };
  const [editingEntry, setEditingEntry] = React.useState<PaymentEntry | null>(null);
  // Editing/deleting a recorded payment is a correction only owners/managers may make.
  const canCorrectPayments = useCan("parties.correctPayments");
  const [viewingSaleId, setViewingSaleId] = React.useState<string | null>(null);
  const [viewingPurchaseId, setViewingPurchaseId] = React.useState<string | null>(null);

  const partiesQuery = useQuery({
    queryKey: ["parties", search],
    queryFn: () => window.api.listParties(search || undefined),
    // Keep the current list on screen while the next search's results load.
    placeholderData: keepPreviousData,
  });

  // The shop-wide totals and the open party pane must not depend on the search box, so
  // they read the unfiltered list. Same key as the list when search is empty (one cache entry).
  const allPartiesQuery = useQuery({
    queryKey: ["parties", ""],
    queryFn: () => window.api.listParties(undefined),
  });
  const allParties = (allPartiesQuery.data ?? []).filter(onPage(page));

  // Cheques live under the khata (as in Vyapar); waiting ones are surfaced here so they aren't forgotten.
  const { data: waitingCheques = [] } = useQuery({
    queryKey: ["cheques", "pending"],
    queryFn: () => window.api.listCheques({ status: "pending" }),
  });

  const selectedParty = allParties.find((p) => p.id === selectedPartyId) ?? null;
  const areaFilter = useAreaFilter(allParties);

  // Ticking for bulk actions (plans/research/khata.md); ⋯ → Deleted shows the deleted ones to restore.
  const [deletedView, setDeletedView] = React.useState(false);
  const deletedQuery = useQuery({
    queryKey: ["parties", "deleted"],
    queryFn: () => window.api.listParties(undefined, { deleted: true }),
    enabled: deletedView,
  });
  const [ticked, setTicked] = React.useState<ReadonlySet<string>>(new Set());
  React.useEffect(() => setTicked(new Set()), [page, deletedView]);
  const shownParties = deletedView
    ? (deletedQuery.data ?? []).filter(onPage(page))
    : (partiesQuery.data ?? []).filter(onPage(page)).filter(areaFilter.matches);
  const tickedParties = shownParties.filter((p) => ticked.has(p.id));
  const tickedIds = tickedParties.map((p) => p.id);
  const clearTicks = () => setTicked(new Set());
  const [deleting, setDeleting] = React.useState<PartyWithBalance[]>([]);
  const [settingArea, setSettingArea] = React.useState<string[]>([]);
  const [sending, setSending] = React.useState<ReminderFor[] | null>(null);
  const bulkToast = useToast();
  const showBulkError = useErrorToast();
  const queryClient = useQueryClient();
  const bulkDone = (message: string) => {
    invalidateBusinessData(queryClient);
    bulkToast.success(message);
    clearTicks();
  };
  const restore = useMutation({
    mutationFn: (ids: string[]) => window.api.restoreParties(ids),
    onSuccess: (count) => bulkDone(k("restored", { count })),
    onError: (e) => showBulkError(e),
  });
  const setReminders = useMutation({
    mutationFn: (remindersOff: boolean) => window.api.setPartiesDetails({ partyIds: tickedIds, remindersOff }),
    onSuccess: (count, off) => bulkDone(t(off ? "parties:bulk.remindersOffDone" : "parties:bulk.remindersOnDone", { count })),
    onError: (e) => showBulkError(e),
  });
  /** One after another (WhatsApp opens one chat at a time), to those who owe; overdue figures from the ageing. */
  async function sendReminders() {
    const owing = tickedParties.filter((p) => p.balance > 0);
    if (owing.length === 0) return bulkToast.error(t("parties:bulk.noneOwe"));
    const ageing = await queryClient
      .fetchQuery({ queryKey: ["reports", "ageing"], queryFn: () => window.api.getReceivablesAgeing() })
      .catch(() => null);
    const byId = new Map((ageing?.rows ?? []).map((r) => [r.partyId, r]));
    setSending(
      owing.map((p) => ({
        partyId: p.id,
        name: p.name,
        phone: p.phone,
        balance: p.balance,
        overdue: byId.get(p.id)?.overdue ?? 0,
        oldestOpenAt: byId.get(p.id)?.oldestOpenAt ?? Date.now(),
        remindersOff: p.remindersOff,
      })),
    );
  }
  const iconAction = (label: string, Icon: LucideIcon, onClick: () => void, pending?: boolean) => (
    <Button
      size="sm"
      variant="ghost"
      className="h-8 w-8 px-0"
      title={label}
      aria-label={label}
      onClick={onClick}
      isLoading={pending}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
  const selection: DataTableSelection | undefined = canManage
    ? {
        selected: ticked,
        onChange: setTicked,
        bar: (
          <>
            <span className="font-medium">{t("parties:bulk.selected", { count: tickedParties.length })}</span>
            <span className="ms-auto flex items-center gap-1">
              {deletedView ? (
                <Button size="sm" variant="outline" isLoading={restore.isPending} onClick={() => restore.mutate(tickedIds)}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {t("parties:bulk.restore")}
                </Button>
              ) : (
                <>
                  {page === "customer" && iconAction(t("parties:bulk.sendReminders"), MessageCircle, () => void sendReminders())}
                  {iconAction(t("parties:bulk.setArea"), MapPin, () => setSettingArea(tickedIds))}
                  <MoreMenu
                    quiet
                    items={[
                      {
                        label: t("common:exportExcel"),
                        icon: FileSpreadsheet,
                        onSelect: () => exportParties(tickedParties, "xlsx"),
                      },
                      { label: t("common:exportCsv"), icon: FileText, onSelect: () => exportParties(tickedParties, "csv") },
                      page === "customer" && {
                        label: t("parties:bulk.remindersOff"),
                        icon: BellOff,
                        onSelect: () => setReminders.mutate(true),
                      },
                      page === "customer" && {
                        label: t("parties:bulk.remindersOn"),
                        icon: Bell,
                        onSelect: () => setReminders.mutate(false),
                      },
                      { label: t("parties:bulk.delete"), icon: Trash2, onSelect: () => setDeleting(tickedParties) },
                    ]}
                  />
                </>
              )}
            </span>
          </>
        ),
        selectPageLabel: k("selectAll"),
        selectRowLabel: t("parties:bulk.selectRow", { name: "" }),
        clearLabel: t("parties:bulk.clear"),
      }
    : undefined;

  // The totals follow the area filter: "how much is out in Saddar" before a collection round.
  const totals = allParties.filter(areaFilter.matches).reduce(
    (acc, p) => {
      if (p.balance > 0) acc.get += p.balance;
      else if (p.balance < 0) acc.give += -p.balance;
      return acc;
    },
    { get: 0, give: 0 },
  );

  const selectPartyEmpty = <EmptyState icon={Users} title={k("selectTitle")} description={k("selectDescription")} />;
  const totalsCard = allParties.length > 0 && <KhataTotals give={totals.give} get={totals.get} />;
  const exportAndMore = (
    <>
      <ExportMenu disabled={allParties.length === 0} onExport={(format) => exportParties(allParties, format)} />
      <MoreMenu
        items={[
          {
            label: t("parties:chequesLink"),
            icon: FileCheck2,
            to: "/parties/cheques",
          },
          canManage && {
            label: t("parties:importParties"),
            icon: Upload,
            to: "/parties/import",
          },
          canManage && {
            label: k("deleted"),
            icon: Trash2,
            onSelect: () => {
              closeParty();
              setDeletedView(true);
            },
          },
        ]}
      />
    </>
  );

  return (
    <div className="flex flex-col gap-4 md:h-full">
      {isPhone && selectedParty ? (
        <PageHeader
          title={selectedParty.name}
          back={{ label: t("common:backTo", { page: k("title") }), onClick: closeParty }}
          summary={<PartyBalanceCard party={selectedParty} onEdit={() => setEditingParty(selectedParty)} />}
        />
      ) : (
        <PageHeader
          title={isPhone ? t("nav:khata") : k("title")}
          // Phones: one Khata tab, so customers and suppliers switch here.
          tabs={
            isPhone
              ? [
                  { to: "/customers", label: t("nav:customers") },
                  { to: "/suppliers", label: t("nav:suppliers") },
                ]
              : undefined
          }
          search={<SearchBox value={search} placeholder={k("search")} onSearch={setSearch} />}
          summary={totalsCard}
          toolbar={
            <>
              <AreaFilter filter={areaFilter} />
            </>
          }
          actions={exportAndMore}
          primary={canManage && { label: k("add"), onClick: () => setModalOpen(true) }}
        />
      )}
      {/* Desktop: list and party scroll on their own. Phones: the page scrolls as one. */}
      <div className="flex flex-1 gap-6 md:min-h-0">
        {/* Phones show one pane at a time: the list, or the picked party with a way back. */}
        <div className={cn("flex w-full flex-col gap-4 md:w-80 md:shrink-0", selectedPartyId && "max-md:hidden")}>
          {picking && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-lg border border-accent-200 bg-accent-50 px-4 py-3"
            >
              <p className="text-body font-medium text-accent-900">
                {t(picking === "in" ? "parties:pickWhoPaid" : "parties:pickWhoGot")}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setPicking(null)}>
                {t("common:cancel")}
              </Button>
            </div>
          )}
          {/* Phones: on the coloured band, in the header. */}
          {!isPhone && totalsCard}

          {waitingCheques.length > 0 && (
            <Link
              to="/parties/cheques"
              className="-mt-2 flex items-center gap-2 rounded-md px-1 py-1 text-caption text-neutral-600 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <FileCheck2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
              <span className="flex-1">
                {t("parties:chequesWaiting", {
                  count: waitingCheques.length,
                  amount: formatMoney(waitingCheques.reduce((s, c) => s + c.amount, 0)),
                })}
              </span>
              <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          )}

          {deletedView ? (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5">
                <p className="text-body font-medium text-neutral-900">{k("deleted")}</p>
                <Button variant="ghost" size="sm" onClick={() => setDeletedView(false)}>
                  {t("parties:bulk.backToList")}
                </Button>
              </div>
              <QueryView query={deletedQuery} compact loading={PARTY_LIST_SKELETON}>
                {() =>
                  shownParties.length === 0 ? (
                    <EmptyState compact icon={Trash2} title={k("noDeleted")} description={t("parties:bulk.noDeletedHint")} />
                  ) : (
                    <PartyList
                      parties={shownParties}
                      selectedPartyId={null}
                      // Nothing to open here: a click ticks the row.
                      onSelect={(id) =>
                        setTicked(new Set(ticked.has(id) ? [...ticked].filter((x) => x !== id) : [...ticked, id]))
                      }
                      selection={selection}
                    />
                  )
                }
              </QueryView>
            </>
          ) : (
            /* "No parties at all" needs the unfiltered list; the rows come from the searched one. */
            <QueryView query={allPartiesQuery} compact loading={PARTY_LIST_SKELETON}>
              {() =>
                allParties.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title={k("emptyTitle")}
                    description={k("emptyDescription")}
                    action={canManage ? <Button onClick={() => setModalOpen(true)}>{k("add")}</Button> : undefined}
                  />
                ) : (
                  <QueryView query={partiesQuery} compact loading={PARTY_LIST_SKELETON}>
                    {(found) => {
                      const parties = found.filter(onPage(page)).filter(areaFilter.matches);
                      return parties.length === 0 ? (
                        <EmptyState
                          compact
                          icon={Search}
                          title={search ? t("parties:noSearchResults", { search }) : t("parties:noneInArea")}
                          description={search ? t("parties:noSearchResultsHint") : t("parties:noneInAreaHint")}
                        />
                      ) : (
                        <PartyList parties={parties} selectedPartyId={selectedPartyId} onSelect={pick} selection={selection} />
                      );
                    }}
                  </QueryView>
                )
              }
            </QueryView>
          )}
        </div>

        <div className={cn("min-w-0 flex-1 md:overflow-y-auto", !selectedPartyId && "max-md:hidden")}>
          {selectedPartyId ? (
            <QueryView
              query={allPartiesQuery}
              loading={
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
                    <div className="flex flex-col gap-2">
                      <Skeleton className="h-6 w-40" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                    <Skeleton className="h-8 w-28" />
                  </div>
                  <SkeletonRows rows={5} columns={5} />
                </div>
              }
            >
              {() =>
                selectedParty ? (
                  <PartyDetail
                    party={selectedParty}
                    onPayment={setPaymentDirection}
                    onEdit={() => setEditingParty(selectedParty)}
                    onBringBack={(payment) => {
                      setRemakingPayment(payment);
                      setPaymentDirection(payment.amountDelta < 0 ? "in" : "out");
                    }}
                    onSelectPayment={canCorrectPayments ? setEditingEntry : () => undefined}
                    onSelectSale={setViewingSaleId}
                    onSelectPurchase={setViewingPurchaseId}
                  />
                ) : (
                  selectPartyEmpty
                )
              }
            </QueryView>
          ) : (
            selectPartyEmpty
          )}
        </div>
      </div>

      <PartyFormModal
        open={modalOpen || !!editingParty}
        party={editingParty}
        onOpenChange={(open) => {
          if (!open) {
            setModalOpen(false);
            setEditingParty(null);
          }
        }}
        newType={page}
        onSaved={(party) => (onPage(page)(party) ? selectParty(party.id) : navigate(partyPath(party.type, party.id)))}
      />

      <PaymentModal
        direction={paymentDirection}
        party={selectedParty}
        from={remakingPayment}
        onClose={() => {
          setPaymentDirection(null);
          setRemakingPayment(null);
        }}
      />
      <EditPaymentDrawer
        entry={editingEntry}
        partyId={selectedPartyId}
        partyName={selectedParty?.name ?? ""}
        onClose={() => setEditingEntry(null)}
      />
      <DeletePartiesDialog
        parties={deleting}
        page={page}
        onClose={() => setDeleting([])}
        onDone={() => (setDeleting([]), clearTicks())}
      />
      <SetPartiesAreaModal
        partyIds={settingArea}
        onClose={() => setSettingArea([])}
        onDone={() => (setSettingArea([]), clearTicks())}
      />
      <ReminderQueue
        reminders={sending}
        onClose={() => {
          setSending(null);
          clearTicks();
        }}
      />
      <SaleDetailDrawer saleId={viewingSaleId} onClose={() => setViewingSaleId(null)} />
      <PurchaseDetailDrawer purchaseId={viewingPurchaseId} onClose={() => setViewingPurchaseId(null)} />
    </div>
  );
}
