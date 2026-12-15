import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Ban, CircleHelp, History, FileDown, HandCoins, Pencil, Plus, Receipt, Trash2, Undo2, UserRound } from "lucide-react";
import {
  Button,
  Input,
  Select,
  Modal,
  Card,
  DataTable,
  EmptyState,
  Skeleton,
  SkeletonRows,
  Stat,
  StatCard,
  DropdownMenuItem,
  useToast,
} from "@business-suite/ui";
import { RowMenu } from "../../components/RowMenu";
import {
  type FbrStatus,
  formatMoney,
  toRupees,
  PAYMENT_MODES,
  SALE_CHANNELS,
  type PaymentMode,
  type PaymentStatus,
  type SaleChannel,
} from "@business-suite/types";
import type { DeleteReasonInput, SaleReportRow } from "@business-suite/core";
import { getThisMonthRange, formatDateLabel, type DateRange } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable, type TableFormat } from "../../lib/spreadsheet";
import { ExportMenu } from "../../components/ExportMenu";
import { MoreMenu, PageHeader } from "../../components/PageHeader";
import { InvoiceScreen } from "../../components/InvoiceScreen";
import { ReceiptScreen } from "../../components/ReceiptScreen";
import {
  CheckboxChoices,
  ChoiceFilter,
  ContactAvatar,
  DateRangeButton,
  FilterSection,
  PaymentStatusFilter,
  SearchBox,
  SortChoices,
  ToolbarFilter,
  type ListSort,
} from "../../components/ListToolbar";
import { billFromSale, loadSaleBill } from "../../lib/bill";
import { PrintBills, PrintBillsButton, useDocumentSelection } from "../../components/DocumentSelection";
import type { SalePrefill } from "../SaleScreen";
import { useOpenParam } from "../../lib/use-open-param";
import { useReportBack } from "../../lib/page-bar";
import { ipcErrorMessage } from "../../lib/errors";
import { useErrorToast } from "../../lib/use-error-toast";
import { useCan } from "../../lib/use-can";
import { SaleDetailDrawer } from "../../components/DocumentDrawers";
import { QueryView } from "../../components/QueryStates";
import { BranchFilter, useBranchName, useBranchView } from "../../components/BranchFilter";
import { useHereBranchId } from "../../lib/use-branch-count";
import { loadSalePrefill } from "../../lib/sale-prefill";
import { DeletedSales } from "./DeletedSales";
import { DeletedViewNote, useDeletedView } from "../../components/DeletedView";
import { SaleDeleteDialog } from "./SaleDeleteDialog";
import { invalidateBusinessData } from "../../lib/invalidate";
import { FbrBadge } from "../../components/FbrBill";
import { FbrCancelDialog } from "../../components/FbrCancelDialog";
import { useFbrOn } from "../../lib/fbr";

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function RecordPaymentModal({ open, sale, onClose }: { open: boolean; sale: SaleReportRow | null; onClose: () => void }) {
  const { t } = useTranslation(["reports", "common"]);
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

/**
 * The Sales page (plans/research/document-lists.md): every sale with totals, filters and export;
 * "Add Sale" opens the invoice form and a row opens the bill. Owners and admins see any range;
 * a cashier (no reports.view) gets only their own sales from today, enforced by the backend.
 */
/** The FBR filter's choices and the states each shows. */
const FBR_VIEWS = {
  problems: ["failed", "unknown"],
  waiting: ["pending", "sending"],
  sent: ["sent"],
} satisfies Record<string, FbrStatus[]>;
type FbrView = keyof typeof FBR_VIEWS;

export function SalesScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const canSeeAll = useCan("reports.view");
  const canReturn = useCan("sales.return");
  const canCollect = useCan("sales.collectPayment");
  // The bill's history needs what opening a bill's details needs.
  const canSeeHistory = useCan("parties.view");
  // The bill drawer: from "View history" (opens on the history) or an FBR badge.
  const [drawer, setDrawer] = React.useState<{ id: string; history: boolean } | null>(null);
  const canVoid = useCan("sales.void");
  // Sales → ⋯ → Deleted bills (plans/research/bills.md "Deleted bills"); ?view=deleted from the bell.
  const { on: deletedView, show: showDeleted } = useDeletedView();

  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const [channels, setChannels] = React.useState<Set<SaleChannel>>(new Set());
  const [statuses, setStatuses] = React.useState<Set<PaymentStatus>>(new Set());
  const [paymentModes, setPaymentModes] = React.useState<Set<PaymentMode>>(new Set());
  // FBR filter (only while the shop is on FBR).
  const fbrOn = useFbrOn();
  const [fbrView, setFbrView] = React.useState<FbrView | "">("");
  // "" = everyone. Staff who have left stay listed (after the others) so their old sales can be found.
  const [staffId, setStaffId] = React.useState("");
  const staffQuery = useQuery({ queryKey: ["users"], queryFn: () => window.api.listUsers(), enabled: canSeeAll });
  const staff = [...(staffQuery.data ?? [])].sort((a, b) => Number(a.archivedAt != null) - Number(b.archivedAt != null));
  const [sortBy, setSortBy] = React.useState<ListSort>("newest");
  const [amountMin, setAmountMin] = React.useState<number | undefined>(undefined);
  const [amountMax, setAmountMax] = React.useState<number | undefined>(undefined);
  const [amountDraft, setAmountDraft] = React.useState<{
    min?: number;
    max?: number;
  }>({});
  const [search, setSearch] = React.useState("");
  const [paymentTarget, setPaymentTarget] = React.useState<SaleReportRow | null>(null);
  // An opened bill (?invoice=<saleId>: a row, the command palette): a reprint in the sale's own
  // layout, the till receipt for POS sales, A4 for the Sale screen's. A page of its own on phones.
  const opened = useOpenParam("invoice");
  const openBill = opened.open;
  const billQuery = useQuery({
    queryKey: ["sales", "detail", opened.openId],
    queryFn: () => window.api.getSaleDetail(opened.openId!),
    enabled: !!opened.openId,
  });
  const reprint = billQuery.data
    ? { bill: billFromSale(billQuery.data, { duplicate: true }), onReceipt: billQuery.data.channel === "pos" }
    : null;
  // Tick bills → print them all (one per page) or export just those rows.
  const [printIds, setPrintIds] = React.useState<string[] | null>(null);
  const stopPrinting = () => setPrintIds(null);
  const backTo = opened.openId ? opened.close : printIds ? stopPrinting : null;
  useReportBack(backTo ? { label: t("sales:backToList"), onClick: backTo } : undefined);
  const billFailed = billQuery.isError || (billQuery.isSuccess && !billQuery.data);
  React.useEffect(() => {
    if (!billFailed) return;
    if (billQuery.error) showError(billQuery.error, t("reports:sale.toast.openInvoiceFailed"));
    else toast.error(t("reports:sale.toast.openInvoiceFailed"), { description: t("reports:sale.toast.saleNotFound") });
    opened.close();
    // Once per failed bill.
  }, [billFailed]);
  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const [voidTarget, setVoidTarget] = React.useState<SaleReportRow | null>(null);

  const [fbrCancelId, setFbrCancelId] = React.useState<string | null>(null);

  // "Edit" never voids anything here: it only opens the sale prefilled on the Sale screen.
  // The original is voided atomically when (and only if) the corrected sale is saved
  // (see replaceSale in core). Abandoning the edit leaves the original untouched.
  const editMutation = useMutation({
    mutationFn: async (sale: SaleReportRow): Promise<SalePrefill> => {
      const prefill = await loadSalePrefill(sale, "edit");
      if (!prefill) throw new Error(t("reports:sale.toast.saleNotFound"));
      return prefill;
    },
    onSuccess: (prefill) => navigate("/sales/new", { state: { prefill } }),
    onError: (e) => showError(e, t("reports:sale.toast.openSaleFailed")),
  });

  const voidMutation = useMutation({
    mutationFn: ({ sale, why }: { sale: SaleReportRow; why: DeleteReasonInput }) => window.api.voidSale(sale.id, why),
    onSuccess: (_, { sale }) => {
      invalidateBusinessData(queryClient);
      toast.success(t("reports:sale.toast.voided", { invoiceNumber: sale.invoiceNumber }), {
        description: t("sales:deleted.toastHint"),
        action: { label: t("common:deletedView.open"), onClick: () => showDeleted(true) },
      });
      setVoidTarget(null);
    },
  });

  const { branchId, canPick } = useBranchView();
  const branchName = useBranchName();
  // A sale is voided or edited only at its own branch (its cash is in that drawer).
  const here = useHereBranchId();
  const filters = {
    branchId,
    channels: channels.size > 0 ? [...channels] : undefined,
    statuses: statuses.size > 0 ? [...statuses] : undefined,
    paymentModes: paymentModes.size > 0 ? [...paymentModes] : undefined,
    createdBy: staffId || undefined,
    amountMin,
    amountMax,
    search: search || undefined,
    sortBy,
    deleted: deletedView || undefined,
    fbrStatuses: fbrView ? FBR_VIEWS[fbrView] : undefined,
  };

  const saleQuery = useQuery({
    queryKey: ["reports", "sale", range.start, range.end, filters],
    queryFn: () => window.api.listSales(range.start, range.end, filters),
    placeholderData: keepPreviousData,
  });
  const { data } = saleQuery;
  const hasFilters =
    channels.size > 0 ||
    statuses.size > 0 ||
    paymentModes.size > 0 ||
    !!staffId ||
    !!fbrView ||
    amountMin != null ||
    amountMax != null ||
    !!search;

  const channelLabel = (channel: string) => (channel === "pos" ? t("reports:sale.channelPos") : t("reports:sale.channelInvoice"));
  const modeLabel = (mode: string) => t(`reports:sale.filters.method${capitalized(mode)}`);
  const statusLabel = (r: SaleReportRow) =>
    [t(`common:paymentStatus.${r.paymentStatus}`), r.paymentMode && modeLabel(r.paymentMode)].filter(Boolean).join(" · ");

  const exportSales = (rows: SaleReportRow[], format: TableFormat) =>
    downloadTable(
      "sales",
      [
        {
          header: t("common:date"),
          get: (r: SaleReportRow) => formatDateLabel(r.date),
        },
        {
          header: t("reports:sale.invoiceNumber"),
          get: (r: SaleReportRow) => r.invoiceNumber,
        },
        {
          header: t("reports:sale.channel"),
          get: (r: SaleReportRow) => channelLabel(r.channel),
        },
        {
          header: t("reports:sale.party"),
          get: (r: SaleReportRow) => r.partyName ?? t("common:walkInCustomer"),
        },
        {
          header: t("reports:sale.status"),
          get: statusLabel,
        },
        {
          header: t("common:total"),
          get: (r: SaleReportRow) => csvMoney(r.total),
        },
        {
          header: t("reports:sale.balance"),
          get: (r: SaleReportRow) => csvMoney(r.balance),
        },
      ],
      rows,
      format,
    );
  const selection = useDocumentSelection({
    rows: data?.rows ?? [],
    getId: (r) => r.id,
    amountOf: (r) => r.total,
    actions: (ticked) => (
      <>
        <PrintBillsButton count={ticked.length} onPrint={() => setPrintIds(ticked.map((r) => r.id))} />
        <ExportMenu onExport={(format) => exportSales(ticked, format)} />
      </>
    ),
  });

  if (reprint) {
    const done = opened.close;
    return reprint.onReceipt ? (
      <ReceiptScreen bill={reprint.bill} printerType={onboardingStatus?.business.printerPreference ?? "a4"} onDone={done} />
    ) : (
      <InvoiceScreen invoice={reprint.bill} onDone={done} />
    );
  }

  if (printIds) {
    return (
      <PrintBills
        ids={printIds}
        load={(id) => loadSaleBill(id, { duplicate: true })}
        fileName="Sale-bills.pdf"
        onDone={stopPrinting}
      />
    );
  }

  const moreFilters =
    (channels.size > 0 ? 1 : 0) + (sortBy !== "newest" ? 1 : 0) + (amountMin != null || amountMax != null ? 1 : 0);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("reports:sale.title")}
        info={canSeeAll ? undefined : t("reports:sale.ownToday")}
        search={<SearchBox value={search} placeholder={t("reports:sale.filters.searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            {canSeeAll && <DateRangeButton range={range} onChange={setRange} />}
            <BranchFilter />
            <PaymentStatusFilter value={statuses} onChange={setStatuses} />
            <ToolbarFilter label={t("reports:sale.filters.method")} active={paymentModes.size > 0}>
              <CheckboxChoices
                options={PAYMENT_MODES.map((m) => ({
                  value: m,
                  label: modeLabel(m),
                }))}
                selected={paymentModes}
                onChange={setPaymentModes}
              />
            </ToolbarFilter>
            {fbrOn && (
              <ChoiceFilter
                label={t("sales:fbr.filter.label")}
                active={!!fbrView}
                value={fbrView}
                onChange={setFbrView}
                options={[
                  { value: "" as const, label: t("sales:fbr.filter.all") },
                  ...(Object.keys(FBR_VIEWS) as FbrView[]).map((v) => ({ value: v, label: t(`sales:fbr.filter.${v}`) })),
                ]}
              />
            )}
            {staff.length > 1 && (
              <ChoiceFilter
                label={t("reports:sale.filters.staff")}
                icon={UserRound}
                active={!!staffId}
                value={staffId}
                onChange={setStaffId}
                options={[
                  { value: "", label: t("reports:sale.filters.allStaff") },
                  ...staff.map((u) => ({ value: u.id, label: u.archivedAt ? t("reports:staffLeft", { name: u.name }) : u.name })),
                ]}
              />
            )}
            <ToolbarFilter label={t("common:list.filters")} count={moreFilters}>
              <FilterSection label={t("reports:sale.filters.view")}>
                <CheckboxChoices
                  options={SALE_CHANNELS.map((c) => ({
                    value: c,
                    label: channelLabel(c),
                  }))}
                  selected={channels}
                  onChange={setChannels}
                />
              </FilterSection>
              <SortChoices value={sortBy} onChange={setSortBy} />
              <FilterSection label={t("reports:sale.filters.amount")}>
                <div className="flex flex-col gap-2">
                  <Input
                    type="number"
                    placeholder={t("reports:sale.filters.minAmount")}
                    value={amountDraft.min ?? ""}
                    onChange={(e) =>
                      setAmountDraft((d) => ({
                        ...d,
                        min: e.target.value ? Number(e.target.value) : undefined,
                      }))
                    }
                  />
                  <Input
                    type="number"
                    placeholder={t("reports:sale.filters.maxAmount")}
                    value={amountDraft.max ?? ""}
                    onChange={(e) =>
                      setAmountDraft((d) => ({
                        ...d,
                        max: e.target.value ? Number(e.target.value) : undefined,
                      }))
                    }
                  />
                  <Button
                    size="sm"
                    onClick={() => {
                      setAmountMin(amountDraft.min);
                      setAmountMax(amountDraft.max);
                    }}
                  >
                    {t("reports:sale.filters.apply")}
                  </Button>
                </div>
              </FilterSection>
            </ToolbarFilter>
          </>
        }
        actions={
          <>
            {!deletedView && <ExportMenu disabled={!data} onExport={(format) => data && exportSales(data.rows, format)} />}
            <MoreMenu
              items={[
                canSeeAll && !deletedView && { label: t("sales:deleted.title"), icon: Trash2, onSelect: () => showDeleted(true) },
              ]}
            />
            <Button asChild variant="outline" size="sm">
              <Link to="/pos">{t("reports:sale.quickSale")}</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/sales/new">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("reports:sale.addSale")}
              </Link>
            </Button>
          </>
        }
      />

      {deletedView ? (
        <DeletedViewNote note={t("sales:deleted.note")} backLabel={t("sales:deleted.back")} onBack={() => showDeleted(false)} />
      ) : (
        <QueryView query={saleQuery} compact loading={<Skeleton className="h-28 w-full rounded-xl" />}>
          {(report) => (
            <StatCard className="sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={t("reports:sale.totalSales")} value={formatMoney(report.totalAmount)} size="lg" />
              <Stat label={t("reports:sale.bills")} value={report.rows.length} />
              <Stat label={t("reports:sale.totalPaid")} value={formatMoney(report.totalPaid)} />
              <Stat
                label={t("reports:sale.totalUnpaid")}
                value={formatMoney(report.totalUnpaid)}
                tone={report.totalUnpaid > 0 ? "negative" : "neutral"}
              />
            </StatCard>
          )}
        </QueryView>
      )}

      <Card className="p-0">
        <QueryView query={saleQuery} compact loading={<SkeletonRows columns={8} className="shadow-none ring-0" />}>
          {(report) =>
            deletedView ? (
              <DeletedSales rows={report.rows} filtered={hasFilters} />
            ) : (
              <>
                <DataTable<SaleReportRow>
                  className="shadow-none ring-0"
                  rows={report.rows}
                  totals={{
                    label: t("common:total"),
                    values: {
                      total: formatMoney(report.totalAmount),
                      balance: formatMoney(report.totalUnpaid),
                    },
                  }}
                  getRowId={(r) => r.id}
                  selection={selection}
                  onRowClick={(r) => openBill(r.id)}
                  emptyState={
                    <EmptyState
                      icon={Receipt}
                      title={hasFilters ? t("reports:sale.emptyFilteredTitle") : t("reports:sale.emptyTitle")}
                      description={hasFilters ? t("reports:sale.emptyFilteredDescription") : t("reports:sale.emptyDescription")}
                      action={
                        !hasFilters && (
                          <Button asChild>
                            <Link to="/sales/new">{t("reports:sale.addSale")}</Link>
                          </Button>
                        )
                      }
                    />
                  }
                  columns={[
                    {
                      key: "date",
                      header: t("common:date"),
                      render: (r) => formatDateLabel(r.date),
                    },
                    {
                      key: "number",
                      header: t("reports:sale.invoiceNumber"),
                      // A real button, so the bill opens from the keyboard too (the row click is mouse-only).
                      render: (r) => (
                        <button
                          type="button"
                          className="font-medium text-neutral-900 hover:text-accent-700 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            openBill(r.id);
                          }}
                        >
                          {r.invoiceNumber}
                        </button>
                      ),
                    },
                    ...(canPick && !branchId
                      ? [
                          {
                            key: "branch",
                            header: t("common:branchFilter.label"),
                            render: (r: SaleReportRow) => branchName(r.branchId),
                          },
                        ]
                      : []),
                    {
                      key: "channel",
                      mobile: "hidden",
                      header: t("reports:sale.channel"),
                      render: (r) => channelLabel(r.channel),
                    },
                    {
                      key: "party",
                      mobile: "title",
                      header: t("reports:sale.party"),
                      render: (r) => (
                        <span className="flex items-center gap-2">
                          <ContactAvatar name={r.partyName} fallback={t("common:walkInCustomer")} />
                          {r.partyName ?? t("common:walkInCustomer")}
                        </span>
                      ),
                    },
                    {
                      key: "status",
                      header: t("reports:sale.status"),
                      render: (r) => (
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {statusLabel(r)}
                          {r.fbrStatus && (
                            <FbrBadge status={r.fbrStatus} onClick={() => setDrawer({ id: r.id, history: false })} />
                          )}
                        </span>
                      ),
                    },
                    {
                      key: "total",
                      mobile: "value",
                      header: t("common:total"),
                      align: "end",
                      render: (r) => (
                        <span className="flex flex-col items-end">
                          {formatMoney(r.total)}
                          {r.returned > 0 && (
                            <span className="text-caption text-neutral-500">
                              {t("reports:sale.returnedBadge", {
                                amount: formatMoney(r.returned),
                              })}
                            </span>
                          )}
                        </span>
                      ),
                    },
                    {
                      key: "balance",
                      mobile: "hidden",
                      header: t("reports:sale.balance"),
                      align: "end",
                      render: (r) => (
                        <span className={r.balance > 0 ? "font-medium text-danger-600" : "text-neutral-400"}>
                          {formatMoney(r.balance)}
                        </span>
                      ),
                    },
                    {
                      key: "actions",
                      header: "",
                      align: "end",
                      render: (r) => (
                        <RowMenu name={r.invoiceNumber}>
                          <DropdownMenuItem onSelect={() => openBill(r.id)}>
                            <FileDown className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                            {t("reports:sale.actions.downloadInvoice")}
                          </DropdownMenuItem>
                          {canSeeHistory && (
                            <DropdownMenuItem onSelect={() => setDrawer({ id: r.id, history: true })}>
                              <History className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("common:billHistory.view")}
                            </DropdownMenuItem>
                          )}
                          {canReturn && (
                            <DropdownMenuItem onSelect={() => navigate(`/returns?sale=${encodeURIComponent(r.id)}`)}>
                              <Undo2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("reports:sale.actions.returnItems")}
                            </DropdownMenuItem>
                          )}
                          {r.balance > 0 && canCollect && (
                            <DropdownMenuItem onSelect={() => setPaymentTarget(r)}>
                              <HandCoins className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("reports:sale.actions.recordPayment")}
                            </DropdownMenuItem>
                          )}
                          {canVoid && r.branchId && here && r.branchId !== here && (
                            <DropdownMenuItem disabled>
                              <Pencil className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("reports:sale.actions.otherBranch", { branch: branchName(r.branchId) })}
                            </DropdownMenuItem>
                          )}
                          {canVoid &&
                            (!r.branchId || !here || r.branchId === here) &&
                            // FBR has this bill, or may have it: no edit or delete (core refuses), only a cancel at FBR.
                            (r.fbrStatus === "sent" ? (
                              <DropdownMenuItem onSelect={() => setFbrCancelId(r.id)} className="text-danger-600">
                                <Ban className="h-4 w-4 text-danger-400" aria-hidden="true" />
                                {t("sales:fbr.cancel.open")}
                              </DropdownMenuItem>
                            ) : r.fbrStatus === "sending" || r.fbrStatus === "unknown" ? (
                              <DropdownMenuItem
                                disabled={r.fbrStatus === "sending"}
                                onSelect={() => setDrawer({ id: r.id, history: false })}
                              >
                                <CircleHelp className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                                {t(`sales:fbr.locked.${r.fbrStatus}`)}
                              </DropdownMenuItem>
                            ) : (
                              <>
                                {/* A bill with a return can't be changed (core refuses: the return would count twice). */}
                                <DropdownMenuItem disabled={r.returned > 0} onSelect={() => editMutation.mutate(r)}>
                                  <Pencil className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                                  {r.returned > 0 ? t("sales:deleted.hasReturnEdit") : t("common:edit")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setVoidTarget(r)} className="text-danger-600">
                                  <Trash2 className="h-4 w-4 text-danger-400" aria-hidden="true" />
                                  {t("common:delete")}
                                </DropdownMenuItem>
                              </>
                            ))}
                        </RowMenu>
                      ),
                    },
                  ]}
                />
              </>
            )
          }
        </QueryView>
      </Card>

      <SaleDetailDrawer saleId={drawer?.id ?? null} historyOpen={drawer?.history} onClose={() => setDrawer(null)} />
      <RecordPaymentModal open={paymentTarget !== null} sale={paymentTarget} onClose={() => setPaymentTarget(null)} />
      <FbrCancelDialog saleId={fbrCancelId} onClose={() => setFbrCancelId(null)} />
      <SaleDeleteDialog
        sale={voidTarget}
        onClose={() => {
          setVoidTarget(null);
          voidMutation.reset();
        }}
        onConfirm={(why) => voidTarget && voidMutation.mutate({ sale: voidTarget, why })}
        isLoading={voidMutation.isPending}
        error={voidMutation.error ? ipcErrorMessage(voidMutation.error) : null}
      />
    </div>
  );
}
