import * as React from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { History, Plus, Printer, Receipt, Trash2, UserRound } from "lucide-react";
import { Button, Input, Card, DataTable, EmptyState, Skeleton, SkeletonRows, Stat, StatCard, useToast } from "@business-suite/ui";
import { RowMenu } from "../../components/RowMenu";
import {
  type FbrStatus,
  formatMoney,
  PAYMENT_MODES,
  SALE_CHANNELS,
  type PaymentMode,
  type PaymentStatus,
  type SaleChannel,
} from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { getThisMonthRange, formatDateLabel, type DateRange } from "../../lib/date-range";
import { csvMoney } from "../../lib/csv";
import { downloadTable, type TableFormat } from "../../lib/spreadsheet";
import { ExportMenu } from "../../components/ExportMenu";
import { MenuItems, MoreMenu, PageHeader } from "../../components/PageHeader";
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
import { useOpenParam } from "../../lib/use-open-param";
import { useReportBack } from "../../lib/page-bar";
import { useErrorToast } from "../../lib/use-error-toast";
import { useCan } from "../../lib/use-can";
import { SaleDetailPage } from "./SaleDetailPage";
import { saleActionTarget, useSaleActions } from "./use-sale-actions";
import { QueryView } from "../../components/QueryStates";
import { BranchFilter, useBranchName, useBranchView } from "../../components/BranchFilter";
import { DeletedSales } from "./DeletedSales";
import { DeletedViewNote, useDeletedView } from "../../components/DeletedView";
import { FbrBadge } from "../../components/FbrBill";
import { useFbrOn } from "../../lib/fbr";

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The Sales page (plans/research/document-lists.md): every sale with totals, filters and export;
 * "Add Sale" opens the invoice form and a row opens the sale's details. Owners and admins see any range;
 * a cashier (no reports.view) gets only their own sales from today, enforced by the backend.
 */
/** How an opened sale shows: its details, the same with its history open, or the printed bill. */
type SaleView = "details" | "history" | "print";

/** The FBR filter's choices and the states each shows. */
const FBR_VIEWS = {
  problems: ["failed", "unknown"],
  waiting: ["pending", "sending"],
  sent: ["sent"],
} satisfies Record<string, FbrStatus[]>;
type FbrView = keyof typeof FBR_VIEWS;

export function SalesScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const canSeeAll = useCan("reports.view");
  // The bill's history needs what opening a bill's details needs.
  const canSeeHistory = useCan("parties.view");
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
  // An opened sale (?invoice=<saleId>: a row, the command palette) shows its details page; Print there (or
  // in the row's menu) shows the bill in the sale's own layout: the till receipt for POS sales, else A4.
  const opened = useOpenParam("invoice");
  const [asked, setAsked] = React.useState<{ id: string; view: SaleView; fromList: boolean } | null>(null);
  const view: SaleView = asked?.id === opened.openId ? asked!.view : "details";
  // Closed: the next one opened (even the same one, from the command palette) starts at its details.
  React.useEffect(() => {
    if (!opened.openId) setAsked(null);
  }, [opened.openId]);
  function openBill(id: string, openAs: SaleView = "details") {
    setAsked({ id, view: openAs, fromList: true });
    opened.open(id);
  }
  // Print closes to where it was opened from: the details page, or the list's menu.
  const closeBill = view === "print" && !asked!.fromList ? () => setAsked({ ...asked!, view: "details" }) : opened.close;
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
  const backTo = opened.openId ? closeBill : printIds ? stopPrinting : null;
  useReportBack(backTo ? { label: t("sales:backToList"), onClick: backTo } : undefined);
  const billFailed = (billQuery.isError && !billQuery.data) || (billQuery.isSuccess && !billQuery.data);
  React.useEffect(() => {
    if (!billFailed) return;
    if (billQuery.error) showError(billQuery.error, t("reports:sale.toast.openFailed"));
    else toast.error(t("reports:sale.toast.openFailed"), { description: t("reports:sale.toast.saleNotFound") });
    opened.close();
    // Once per failed bill.
  }, [billFailed]);
  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const { actionsFor, editing, dialogs } = useSaleActions({ onDeleted: opened.close, onOpen: openBill });

  const { branchId, canPick } = useBranchView();
  const branchName = useBranchName();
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

  if (opened.openId && view === "print" && reprint) {
    return reprint.onReceipt ? (
      <ReceiptScreen bill={reprint.bill} printerType={onboardingStatus?.business.printerPreference ?? "a4"} onDone={closeBill} />
    ) : (
      <InvoiceScreen invoice={reprint.bill} onDone={closeBill} />
    );
  }

  if (opened.openId) {
    return (
      <>
        <SaleDetailPage
          key={opened.openId}
          sale={billQuery.data ?? undefined}
          actions={billQuery.data && actionsFor(saleActionTarget(billQuery.data))}
          editing={editing}
          historyOpen={view === "history"}
          onPrint={() => setAsked({ id: opened.openId!, view: "print", fromList: false })}
          onOpenSale={(id) => openBill(id, "history")}
          onClose={closeBill}
        />
        {dialogs}
      </>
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

  const rowActions = (r: SaleReportRow) => {
    const { returnItems, collect, edit, others } = actionsFor(r);
    return [
      { label: t("common:print"), icon: Printer, onSelect: () => openBill(r.id, "print") },
      canSeeHistory && { label: t("common:billHistory.view"), icon: History, onSelect: () => openBill(r.id, "history") },
      returnItems,
      collect,
      edit,
      ...others,
    ];
  };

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
                          {r.fbrStatus && <FbrBadge status={r.fbrStatus} onClick={() => openBill(r.id)} />}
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
                          <MenuItems items={rowActions(r)} />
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

      {dialogs}
    </div>
  );
}
