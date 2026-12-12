import * as React from "react";
import { useParams, Link } from "react-router-dom";
import { BackLink } from "../components/BackLink";
import { usePageTitle, useReportBack } from "../lib/page-bar";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowLeftRight, FileText, ImagePlus, ImageOff, Package, Pencil } from "lucide-react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  Input,
  Skeleton,
  SkeletonCard,
  SkeletonRows,
  cn,
  useToast,
  CardTitle,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { updateItemSchema } from "@business-suite/core/client";
import type { ItemLedgerRow, ItemWithStock } from "@business-suite/core";
import {
  formatDateLabel,
  getThisMonthRange,
  dateInputValue,
  withRangeStart,
  withRangeEnd,
  type DateRange,
} from "../lib/date-range";
import { dataUrlToBase64 } from "../lib/image";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";
import { ItemFormModal, pickItemPhoto, type ItemFormValues } from "../components/ItemFormModal";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { useUndoAction } from "../lib/use-undo-action";
import { invalidateBusinessData } from "../lib/invalidate";
import { QueryView } from "../components/QueryStates";
import { StockMoveType, StockQty } from "../components/StockMoveType";
import { categoryPath, useItemList } from "../lib/item-lists";
import { useItemPacks } from "../lib/line-packs";
import { packBreakdown } from "@business-suite/core/client";
import { ServiceTag } from "../components/ServiceTag";
import { ItemBranchesCard } from "../components/ItemBranchesCard";
import { useBranchCount } from "../lib/use-branch-count";

/** One label / value line in the detail cards. */
function DetailRow({ label, value, labelTitle }: { label: string; value: React.ReactNode; labelTitle?: string }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-body text-neutral-600" title={labelTitle}>
        {label}
      </span>
      <span className="text-body font-medium text-neutral-900">{value}</span>
    </div>
  );
}

/** Placeholder for label / value lines while a card loads. */
function DetailRowsSkeleton({ labelWidth }: { labelWidth: string }) {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center justify-between">
          <Skeleton className={cn("h-4", labelWidth)} />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </>
  );
}

function ItemLedgerTable({ rows }: { rows: ItemLedgerRow[] }) {
  const { t } = useTranslation(["items", "common"]);

  if (rows.length === 0) {
    return <EmptyState icon={FileText} title={t("items:ledger.emptyTitle")} description={t("items:ledger.emptyDescription")} />;
  }

  return (
    <DataTable<ItemLedgerRow>
      rows={rows}
      getRowId={(r) => r.id}
      columns={[
        {
          key: "date",
          header: t("common:date"),
          render: (r) => formatDateLabel(r.date),
        },
        {
          key: "reason",
          header: t("items:ledger.type"),
          render: (r) => <StockMoveType row={r} />,
        },
        {
          key: "warehouse",
          header: t("items:ledger.warehouse"),
          render: (r) => r.warehouseName,
        },
        {
          key: "qty",
          header: t("items:ledger.qty"),
          align: "end",
          render: (r) => <StockQty qty={r.changeQty} />,
        },
        {
          key: "runningStock",
          header: t("items:ledger.runningStock"),
          align: "end",
          render: (r) => r.runningStock,
        },
      ]}
    />
  );
}

function EditItemModal({ open, item, onClose }: { open: boolean; item: ItemWithStock; onClose: () => void }) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const packs = useItemPacks();

  const form = useForm<ItemFormValues>({
    resolver: zodResolver(updateItemSchema),
    values: {
      name: item.name,
      sku: item.sku ?? "",
      categoryId: item.categoryId ?? undefined,
      brandId: item.brandId,
      unitId: item.unitId ?? undefined,
      packs: packs
        .filter((p) => p.itemId === item.id)
        .map((p) => ({ id: p.id, unitId: p.unitId, factor: p.factor, barcode: p.barcode ?? undefined })),
      salePrice: item.salePrice / 100,
      purchasePrice: item.purchasePrice != null ? item.purchasePrice / 100 : undefined,
      wholesalePrice: item.wholesalePrice != null ? item.wholesalePrice / 100 : undefined,
      minWholesaleQty: item.minWholesaleQty ?? undefined,
      minStockAlert: item.minStockAlert ?? undefined,
      taxTypeId: item.taxTypeId,
      isService: item.isService,
    },
  });

  const mutation = useMutation({
    mutationFn: (values: ItemFormValues) => window.api.updateItem(item.id, values),
    onSuccess: (_updated, values) => {
      // Price changes move stock value in reports and Home, not just this item.
      invalidateBusinessData(queryClient);
      onClose();
      toast.success(t("items:feedback.itemSaved", { name: values.name }));
    },
    onError: (e) => showError(e),
  });

  function handleClose() {
    form.reset();
    onClose();
  }

  return (
    <ItemFormModal
      open={open}
      title={t("items:editItem")}
      form={form}
      onSubmit={(values) => mutation.mutate(values)}
      isSaving={mutation.isPending}
      onClose={handleClose}
      itemId={item.id}
      savedCode={item.sku}
    />
  );
}

function ProfitTrackerCard({ itemId }: { itemId: string }) {
  const { t } = useTranslation(["items", "common"]);
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange());

  const profitQuery = useQuery({
    queryKey: ["items", "profit", itemId, range.start, range.end],
    queryFn: () => window.api.getItemProfitSummary(itemId, range.start, range.end),
  });

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>{t("items:detail.profitTracker")}</CardTitle>
        {/* Phones: the dates on a line of their own, side by side. */}
        <div className="flex items-center gap-1 max-sm:grid max-sm:w-full max-sm:grid-cols-[1fr_auto_1fr]">
          <Input
            type="date"
            value={dateInputValue(range.start)}
            onChange={(e) => setRange((r) => withRangeStart(r, e.target.value))}
            aria-label={t("items:detail.dateFrom")}
            className="h-8 w-auto px-2 max-sm:w-full"
          />
          <span className="text-caption text-neutral-400">–</span>
          <Input
            type="date"
            value={dateInputValue(range.end - 1)}
            onChange={(e) => setRange((r) => withRangeEnd(r, e.target.value))}
            aria-label={t("items:detail.dateTo")}
            className="h-8 w-auto px-2 max-sm:w-full"
          />
        </div>
      </div>
      <div className="mt-3">
        <QueryView
          query={profitQuery}
          compact
          loading={
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-3 w-16" />
              <DetailRowsSkeleton labelWidth="w-24" />
            </div>
          }
        >
          {(profit) => (
            <>
              <p
                className={cn(
                  "text-headline font-semibold tabular-nums",
                  profit.profit >= 0 ? "text-neutral-900" : "text-danger-600",
                )}
              >
                {formatMoney(profit.profit)}
              </p>
              <p className="text-caption text-neutral-500">{t("items:detail.profit")}</p>
              <div className="mt-3 flex flex-col divide-y divide-neutral-100 border-t border-neutral-100">
                <DetailRow label={t("items:detail.unitsSold")} value={profit.unitsSold} />
                <DetailRow label={t("items:detail.totalCost")} value={formatMoney(profit.totalCost)} />
                <DetailRow label={t("items:detail.totalSales")} value={formatMoney(profit.totalSales)} />
              </div>
              {profit.unitsWithEstimatedCost > 0 && (
                <p
                  className="mt-3 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-caption text-warning-800"
                  role="note"
                >
                  {t("items:detail.estimatedCostNote", {
                    count: profit.unitsWithEstimatedCost,
                  })}
                </p>
              )}
            </>
          )}
        </QueryView>
      </div>
    </Card>
  );
}

function StockByWarehouseCard({ item }: { item: ItemWithStock }) {
  const { t } = useTranslation(["items", "common"]);
  const multiBranch = useBranchCount() > 1;
  const stockQuery = useQuery({
    queryKey: ["items", "stock-by-warehouse", item.id],
    queryFn: () => window.api.getItemStockByWarehouse(item.id),
  });

  return (
    <Card>
      <CardTitle className="mb-3">{t("items:stockByWarehouse")}</CardTitle>
      <QueryView
        query={stockQuery}
        compact
        loading={
          <div className="flex flex-col gap-3">
            <DetailRowsSkeleton labelWidth="w-32" />
          </div>
        }
      >
        {(rows) => (
          <div className="flex flex-col divide-y divide-neutral-100">
            {rows.map((row) => (
              <div key={row.warehouseId} className="flex items-center justify-between py-2">
                <span className="text-body text-neutral-700">
                  {multiBranch && row.branchName ? `${row.branchName} · ${row.warehouseName}` : row.warehouseName}
                </span>
                <span className="text-body font-medium text-neutral-900">{row.stock}</span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2">
              <span className="text-body font-semibold text-neutral-900">{t("common:total")}</span>
              <span className="text-body font-semibold text-neutral-900">{item.currentStock}</span>
            </div>
          </div>
        )}
      </QueryView>
    </Card>
  );
}

function ItemLedgerSection({ itemId }: { itemId: string }) {
  const { t } = useTranslation("items");
  const ledgerQuery = useQuery({
    queryKey: ["items", "ledger", itemId],
    queryFn: () => window.api.getItemLedger(itemId),
  });

  return (
    <div>
      <h3 className="mb-2 text-body font-semibold text-neutral-900">{t("ledger.title")}</h3>
      <QueryView query={ledgerQuery} loading={<SkeletonRows rows={5} columns={5} />}>
        {(rows) => <ItemLedgerTable rows={rows} />}
      </QueryView>
    </div>
  );
}

/**
 * The item's photo and its change / remove actions. The item id travels with the mutation,
 * so an Undo clicked after moving to another item still restores the right one.
 */
function useItemPhoto(itemId: string) {
  const { t } = useTranslation("items");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const undoAction = useUndoAction();
  const imageKey = (id: string) => ["items", "image", id];

  const { data: image } = useQuery({
    queryKey: imageKey(itemId),
    queryFn: () => window.api.getItemImage(itemId),
  });

  const mutation = useMutation({
    mutationFn: (vars: { itemId: string; image: string | null }) => window.api.setItemImage(vars.itemId, vars.image),
    onMutate: (vars) => ({
      previous: queryClient.getQueryData<string | null>(imageKey(vars.itemId)) ?? null,
    }),
    onSuccess: (_result, vars, context) => {
      void queryClient.invalidateQueries({ queryKey: imageKey(vars.itemId) });
      if (vars.image) {
        toast.success(t("feedback.photoUpdated"));
        return;
      }
      const previous = context?.previous;
      toast.success(t("feedback.photoRemoved"), {
        action: previous
          ? undoAction(() => window.api.setItemImage(vars.itemId, previous), t("feedback.photoRestored"))
          : undefined,
      });
    },
    onError: (e) => showError(e),
  });

  return {
    image,
    change: () => void pickItemPhoto().then((photo) => photo && mutation.mutate({ itemId, image: dataUrlToBase64(photo) })),
    remove: () => mutation.mutate({ itemId, image: null }),
  };
}

function ItemDetail({ item }: { item: ItemWithStock }) {
  const { t } = useTranslation(["items", "common"]);
  const [stockAdjustOpen, setStockAdjustOpen] = React.useState(false);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const canManageItems = useCan("items.manage");
  const multiBranch = useBranchCount() > 1;
  const canAdjustStock = useCan("inventory.adjust");
  const canSeeCosts = useCan("costs.view");

  const { data: categories = [] } = useItemList("categories");
  const { data: brands = [] } = useItemList("brands");
  const { data: units = [] } = useItemList("units");
  const category = categories.find((c) => c.id === item.categoryId);
  const itemPacks = useItemPacks().filter((p) => p.itemId === item.id);
  const unitName = (id: string | null) => units.find((u) => u.id === id)?.name;
  const packedStock = packBreakdown(item.currentStock, item.id, unitName(item.unitId) ?? null, itemPacks);
  const unknownCost = t("items:detail.averageCostUnknown");
  const photo = useItemPhoto(item.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* Phones: the top bar has the back arrow. */}
          <span className="max-md:hidden">
            <BackLink to="/items" label={t("items:detail.back")} />
          </span>
          <button
            type="button"
            onClick={photo.change}
            disabled={!canManageItems}
            className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-400 hover:border-accent-400"
            title={t("items:image.change")}
          >
            {photo.image ? (
              <img src={`data:image/jpeg;base64,${photo.image}`} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-headline text-neutral-900">{item.name}</h1>
              {canManageItems && (
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  aria-label={t("items:editItem")}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {item.sku && (
              <p className="text-caption text-neutral-400">
                <span>{t("items:columns.sku")}</span> <span className="font-mono text-neutral-500">{item.sku}</span>
              </p>
            )}
            {photo.image && canManageItems && (
              <button
                type="button"
                onClick={photo.remove}
                className="mt-0.5 flex items-center gap-1 text-caption text-danger-600 hover:underline"
              >
                <ImageOff className="h-3 w-3" aria-hidden="true" />
                {t("items:image.remove")}
              </button>
            )}
          </div>
        </div>
        {canAdjustStock && !item.isService && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStockAdjustOpen(true)}>
              {t("items:stockInOut")}
            </Button>
            <Button variant="outline" onClick={() => setTransferOpen(true)}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              {t("items:transferStock")}
            </Button>
          </div>
        )}
      </div>

      {(item.categoryId || item.brandId || item.unitId) && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-caption text-neutral-500">
          {item.categoryId && (
            <span>
              {t("items:form.category")}:{" "}
              <span className="text-neutral-800">{category ? categoryPath(category, categories) : "—"}</span>
            </span>
          )}
          {item.brandId && (
            <span>
              {t("items:form.brand")}:{" "}
              <span className="text-neutral-800">{brands.find((b) => b.id === item.brandId)?.name ?? "—"}</span>
            </span>
          )}
          {item.unitId && (
            <span>
              {t("items:form.unit")}:{" "}
              <span className="text-neutral-800">
                {unitName(item.unitId) ?? "—"}
                {itemPacks.map((p) => ` · 1 ${p.unitName} = ${p.factor} ${unitName(item.unitId) ?? ""}`).join("")}
              </span>
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("items:detail.itemDetails")}</CardTitle>
          <p className="mt-3 text-headline font-semibold tabular-nums text-neutral-900">{formatMoney(item.salePrice)}</p>
          <p className="text-caption text-neutral-500">{t("items:detail.sellingPrice")}</p>
          <div className="mt-3 flex flex-col divide-y divide-neutral-100 border-t border-neutral-100">
            {canSeeCosts && !item.isService && (
              <DetailRow
                label={t("items:detail.averageCost")}
                labelTitle={t("items:detail.averageCostHint")}
                value={item.averageCost != null ? formatMoney(item.averageCost) : unknownCost}
              />
            )}
            {canSeeCosts && !item.isService && (
              <DetailRow
                label={t("items:detail.lastPurchasePrice")}
                value={item.purchasePrice != null ? formatMoney(item.purchasePrice) : unknownCost}
              />
            )}
            <DetailRow
              label={t("items:detail.availableStock")}
              value={
                item.isService ? (
                  <ServiceTag />
                ) : (
                  <span className="flex flex-col items-end">
                    {item.currentStock}
                    {packedStock && <span className="text-caption font-normal text-neutral-500">{packedStock}</span>}
                  </span>
                )
              }
            />
            {canSeeCosts && !item.isService && (
              <DetailRow
                label={t("items:detail.stockValue")}
                // Stock on hand but no cost anywhere: unknown, not worth Rs 0.
                value={
                  item.currentStock > 0 && item.stockValue === 0 && item.averageCost == null
                    ? unknownCost
                    : formatMoney(item.stockValue)
                }
              />
            )}
          </div>
        </Card>

        {canSeeCosts && <ProfitTrackerCard itemId={item.id} />}
      </div>

      {multiBranch && <ItemBranchesCard itemId={item.id} />}
      {!item.isService && <StockByWarehouseCard item={item} />}
      {/* A service never moves stock: no stock history to show. */}
      {!item.isService && <ItemLedgerSection itemId={item.id} />}

      <StockAdjustModal open={stockAdjustOpen} itemId={item.id} itemName={item.name} onClose={() => setStockAdjustOpen(false)} />
      <TransferStockModal open={transferOpen} itemId={item.id} onClose={() => setTransferOpen(false)} />
      <EditItemModal open={editOpen} item={item} onClose={() => setEditOpen(false)} />
    </div>
  );
}

function ItemDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Skeleton className="h-9 w-9 rounded-full" />
        <Skeleton className="h-12 w-12 rounded-lg" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SkeletonCard className="h-48" />
        <SkeletonCard className="h-48" />
      </div>
      <SkeletonCard className="h-32" />
    </div>
  );
}

export function ItemDetailScreen() {
  const { itemId } = useParams<{ itemId: string }>();
  const { t } = useTranslation("items");
  useReportBack({ to: "/items", label: t("detail.back") });
  const itemsQuery = useQuery({
    queryKey: ["items"],
    queryFn: () => window.api.listItems(),
  });
  usePageTitle(itemsQuery.data?.find((i) => i.id === itemId)?.name);

  return (
    <QueryView query={itemsQuery} loading={<ItemDetailSkeleton />}>
      {(items) => {
        const item = items.find((i) => i.id === itemId);
        // Keyed by id so per-item state (profit dates, open modals) resets when switching items.
        if (item) return <ItemDetail key={item.id} item={item} />;
        return (
          <div className="flex flex-col gap-4">
            <Link
              to="/items"
              className="flex w-fit items-center gap-2 max-md:hidden rounded-full px-3 py-1.5 text-body text-neutral-600 hover:bg-neutral-100"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t("detail.back")}
            </Link>
            <EmptyState icon={Package} title={t("selectItemTitle")} description={t("selectItemDescription")} />
          </div>
        );
      }}
    </QueryView>
  );
}
