import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { FileText, MoreHorizontal, Plus, Printer, ShoppingCart, Trash2, Undo2 } from "lucide-react";
import {
  Button,
  Card,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  cn,
  Skeleton,
  SkeletonRows,
  Stat,
  StatCard,
  useToast,
} from "@business-suite/ui";
import { formatMoney, type PaymentStatus } from "@business-suite/types";
import type { DeleteReasonInput, PurchaseListRow } from "@business-suite/core";
import { getThisMonthRange, formatDateLabel, type DateRange } from "../../lib/date-range";
import { exportList, PrintList, useDocumentSelection, type ListColumn } from "../../components/DocumentSelection";
import { useCan } from "../../lib/use-can";
import { ExportMenu } from "../../components/ExportMenu";
import { QueryView } from "../../components/QueryStates";
import { PurchaseDetailDrawer } from "../../components/DocumentDrawers";
import { MoreMenu, PageHeader } from "../../components/PageHeader";
import { DeletedViewNote, useDeletedView } from "../../components/DeletedView";
import { ipcErrorMessage } from "../../lib/errors";
import { invalidateBusinessData } from "../../lib/invalidate";
import { DeletedPurchases } from "./DeletedPurchases";
import { PurchaseDeleteDialog } from "./PurchaseDeleteDialog";
import { BranchFilter, useBranchView } from "../../components/BranchFilter";
import { useHereBranchId } from "../../lib/use-branch-count";
import {
  ContactAvatar,
  DateRangeButton,
  PaymentStatusFilter,
  SearchBox,
  SortChoices,
  ToolbarFilter,
  type ListSort,
} from "../../components/ListToolbar";

/**
 * The Purchases page (plans/research/document-lists.md): every purchase bill in the range with
 * what was paid when it was recorded and what went on the supplier's khata; "Add Purchase" opens
 * the form, a row opens the bill. Owners and admins only (purchases.view), so costs stay hidden.
 */
export function PurchasesScreen() {
  const { t } = useTranslation(["purchases", "common"]);
  const navigate = useNavigate();
  const canCreate = useCan("purchases.create");
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const [statuses, setStatuses] = React.useState<Set<PaymentStatus>>(new Set());
  const [sortBy, setSortBy] = React.useState<ListSort>("newest");
  const [search, setSearch] = React.useState("");
  const [viewing, setViewing] = React.useState<string | null>(null);
  // ⋯ → Deleted purchases (plans/research/bills.md "Deleted bills"); deleting is the owner's or an admin's.
  const { canSee: canSeeDeleted, on: deletedView, show: showDeleted } = useDeletedView();
  const canDelete = useCan("sales.void");
  // A purchase is deleted only at its own branch (its stock and money are there).
  const here = useHereBranchId();
  const [deleting, setDeleting] = React.useState<PurchaseListRow | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  const deleteMutation = useMutation({
    mutationFn: ({ purchase, why }: { purchase: PurchaseListRow; why: DeleteReasonInput }) =>
      window.api.voidPurchase(purchase.id, why),
    onSuccess: (_, { purchase }) => {
      invalidateBusinessData(queryClient);
      toast.success(t("purchases:deleted.done", { amount: formatMoney(purchase.total) }), {
        description: t("purchases:deleted.toastHint"),
        action: { label: t("common:deletedView.open"), onClick: () => showDeleted(true) },
      });
      setDeleting(null);
    },
  });

  const { branchId } = useBranchView();
  const filters = {
    branchId,
    statuses: statuses.size > 0 ? [...statuses] : undefined,
    search: search || undefined,
    sortBy,
    deleted: deletedView || undefined,
  };
  const listQuery = useQuery({
    queryKey: ["purchases", "list", range.start, range.end, filters],
    queryFn: () => window.api.listPurchases(range.start, range.end, filters),
    placeholderData: keepPreviousData,
  });
  const hasFilters = statuses.size > 0 || !!search;
  const supplierName = (r: PurchaseListRow) => r.partyName ?? t("purchases:cashPurchase");
  const columns: ListColumn<PurchaseListRow>[] = [
    { header: t("common:date"), get: (r) => formatDateLabel(r.date) },
    { header: t("purchases:billNumber"), get: (r) => r.billNumber ?? "" },
    { header: t("purchases:supplier"), get: supplierName },
    { header: t("common:list.status"), get: (r) => t(`common:paymentStatus.${r.paymentStatus}`) },
    { header: t("common:total"), get: (r) => r.total, money: true },
    { header: t("purchases:list.paid"), get: (r) => r.paid, money: true },
    { header: t("purchases:list.onCredit"), get: (r) => r.onCredit, money: true },
  ];
  // Tick bills → a printed list of them with their total, or export just those rows.
  const [printing, setPrinting] = React.useState<PurchaseListRow[] | null>(null);
  const selection = useDocumentSelection({
    rows: listQuery.data?.rows ?? [],
    getId: (r) => r.id,
    amountOf: (r) => r.total,
    actions: (ticked) => (
      <>
        <Button size="sm" onClick={() => setPrinting(ticked)}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("common:list.printList")}
        </Button>
        <ExportMenu onExport={(format) => exportList("purchases", columns, ticked, format)} />
      </>
    ),
  });
  if (printing) {
    return (
      <PrintList
        title={t("purchases:list.title")}
        // Up to the total, which the list adds up.
        columns={columns.slice(0, 5)}
        rows={printing}
        getId={(r) => r.id}
        total={printing.reduce((s, r) => s + r.total, 0)}
        onDone={() => setPrinting(null)}
        backLabel={t("purchases:list.title")}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("purchases:list.title")}
        info={t("purchases:list.khataNote")}
        search={<SearchBox value={search} placeholder={t("purchases:list.searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            <DateRangeButton range={range} onChange={setRange} />
            <BranchFilter />
            <PaymentStatusFilter value={statuses} onChange={setStatuses} />
            <ToolbarFilter label={t("common:list.filters")} count={sortBy !== "newest" ? 1 : 0}>
              <SortChoices value={sortBy} onChange={setSortBy} />
            </ToolbarFilter>
          </>
        }
        actions={
          <>
            {!deletedView && (
              <ExportMenu
                disabled={!listQuery.data}
                onExport={(format) => listQuery.data && exportList("purchases", columns, listQuery.data.rows, format)}
              />
            )}
            <MoreMenu
              items={[
                canSeeDeleted &&
                  !deletedView && { label: t("purchases:deleted.title"), icon: Trash2, onSelect: () => showDeleted(true) },
              ]}
            />
            {canCreate && (
              <>
                <Button asChild variant="outline" size="sm">
                  <Link to="/purchase-returns">
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                    {t("purchases:returnToSupplier")}
                  </Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/purchases/new">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t("purchases:list.addPurchase")}
                  </Link>
                </Button>
              </>
            )}
          </>
        }
      />

      {deletedView ? (
        <DeletedViewNote
          note={t("purchases:deleted.note")}
          backLabel={t("purchases:deleted.back")}
          onBack={() => showDeleted(false)}
        />
      ) : (
        <QueryView query={listQuery} compact loading={<Skeleton className="h-28 w-full rounded-xl" />}>
          {(list) => (
            <StatCard className="sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={t("purchases:list.totalPurchases")} value={formatMoney(list.totalAmount)} size="lg" />
              <Stat label={t("purchases:list.bills")} value={list.count} />
              <Stat label={t("purchases:list.totalPaid")} value={formatMoney(list.totalPaid)} />
              <Stat label={t("purchases:list.totalOnCredit")} value={formatMoney(list.totalOnCredit)} />
            </StatCard>
          )}
        </QueryView>
      )}

      <Card className="p-0">
        <QueryView query={listQuery} compact loading={<SkeletonRows columns={7} className="shadow-none ring-0" />}>
          {(list) =>
            deletedView ? (
              <DeletedPurchases rows={list.rows} filtered={hasFilters} />
            ) : (
              <DataTable<PurchaseListRow>
                className="shadow-none ring-0"
                rows={list.rows}
                totals={{
                  label: t("common:total"),
                  values: {
                    total: formatMoney(list.totalAmount),
                    paid: formatMoney(list.totalPaid),
                    onCredit: formatMoney(list.totalOnCredit),
                  },
                }}
                getRowId={(r) => r.id}
                selection={selection}
                onRowClick={(r) => setViewing(r.id)}
                emptyState={
                  <EmptyState
                    icon={ShoppingCart}
                    title={hasFilters ? t("purchases:list.emptyFilteredTitle") : t("purchases:list.emptyTitle")}
                    description={hasFilters ? t("purchases:list.emptyFilteredDescription") : t("purchases:list.emptyDescription")}
                    action={
                      !hasFilters &&
                      canCreate && (
                        <Button asChild>
                          <Link to="/purchases/new">{t("purchases:list.addPurchase")}</Link>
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
                    mobileRender: (r) => r.billNumber,
                    header: t("purchases:billNumber"),
                    // A real button, so the bill opens from the keyboard too (the row click is mouse-only).
                    render: (r) => (
                      <button
                        type="button"
                        className={cn(
                          "hover:text-accent-700 hover:underline",
                          r.billNumber ? "font-medium text-neutral-900" : "text-neutral-500",
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewing(r.id);
                        }}
                      >
                        {r.billNumber ?? t("purchases:list.viewBill")}
                      </button>
                    ),
                  },
                  {
                    key: "supplier",
                    mobile: "title",
                    header: t("purchases:supplier"),
                    render: (r) => (
                      <span className="flex items-center gap-2">
                        <ContactAvatar name={r.partyName} fallback={supplierName(r)} />
                        {supplierName(r)}
                      </span>
                    ),
                  },
                  {
                    key: "status",
                    header: t("common:list.status"),
                    render: (r) => t(`common:paymentStatus.${r.paymentStatus}`),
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
                            {t("purchases:list.returnedBadge", {
                              amount: formatMoney(r.returned),
                            })}
                          </span>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: "paid",
                    mobile: "hidden",
                    header: t("purchases:list.paid"),
                    align: "end",
                    render: (r) => formatMoney(r.paid),
                  },
                  {
                    key: "onCredit",
                    mobile: "labelled",
                    mobileRender: (r) =>
                      r.onCredit > 0 ? <span className="text-danger-600">{formatMoney(r.onCredit)}</span> : null,
                    header: t("purchases:list.onCredit"),
                    align: "end",
                    render: (r) => (
                      <span className={r.onCredit > 0 ? "font-medium text-danger-600" : "text-neutral-400"}>
                        {formatMoney(r.onCredit)}
                      </span>
                    ),
                  },
                  {
                    key: "actions",
                    header: "",
                    align: "end",
                    render: (r) => (
                      <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={t("common:list.actionsFor", {
                                name: r.billNumber ?? supplierName(r),
                              })}
                              className="rounded-full p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setViewing(r.id)}>
                              <FileText className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("purchases:list.viewBill")}
                            </DropdownMenuItem>
                            {canCreate && (
                              <DropdownMenuItem
                                onSelect={() => navigate(`/purchase-returns?purchase=${encodeURIComponent(r.id)}`)}
                              >
                                <Undo2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                                {t("common:returnItems")}
                              </DropdownMenuItem>
                            )}
                            {canDelete && (!r.branchId || !here || r.branchId === here) && (
                              <DropdownMenuItem onSelect={() => setDeleting(r)} className="text-danger-600">
                                <Trash2 className="h-4 w-4 text-danger-400" aria-hidden="true" />
                                {t("common:delete")}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ),
                  },
                ]}
              />
            )
          }
        </QueryView>
      </Card>

      <PurchaseDetailDrawer purchaseId={viewing} onClose={() => setViewing(null)} />
      <PurchaseDeleteDialog
        purchase={deleting}
        onClose={() => {
          setDeleting(null);
          deleteMutation.reset();
        }}
        onConfirm={(why) => deleting && deleteMutation.mutate({ purchase: deleting, why })}
        isLoading={deleteMutation.isPending}
        error={deleteMutation.error ? ipcErrorMessage(deleteMutation.error) : null}
      />
    </div>
  );
}
