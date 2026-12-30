import * as React from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowLeftRight,
  Barcode,
  FileText,
  ImageOff,
  ImagePlus,
  Package,
  PackagePlus,
  Pencil,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  Button,
  DataTable,
  EmptyState,
  Skeleton,
  SkeletonCard,
  SkeletonRows,
  Stat,
  StatCard,
  cn,
  useToast,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { packBreakdown, readComposition, stockStatus, updateItemSchema, type StockStatus } from "@business-suite/core/client";
import type { ItemLedgerRow, ItemWithStock } from "@business-suite/core";
import { formatDateLabel, getThisMonthRange, type DateRange } from "../lib/date-range";
import { usePageTitle, useReportBack } from "../lib/page-bar";
import { dataUrlToBase64 } from "../lib/image";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { useUndoAction } from "../lib/use-undo-action";
import { invalidateBusinessData } from "../lib/invalidate";
import { categoryPath, useItemList } from "../lib/item-lists";
import { useItemPacks } from "../lib/line-packs";
import { BackLink } from "../components/BackLink";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";
import { ItemFormModal, pickItemPhoto, type ItemFormValues } from "../components/ItemFormModal";
import { QueryView } from "../components/QueryStates";
import { StockMoveType, StockQty } from "../components/StockMoveType";
import { ServiceTag } from "../components/ServiceTag";
import { MoreMenu, tabClass } from "../components/PageHeader";
import { DateRangeButton } from "../components/ListToolbar";
import { DeleteItemsDialog } from "../components/ItemBulkDialogs";
import { ItemOverview, itemCost } from "./item-detail/ItemOverview";
import { ItemBatches } from "./item-detail/ItemBatches";
import { ItemBills, billTotals, useItemBills } from "./item-detail/ItemBills";
import { ItemFormula } from "../components/ItemFormula";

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
      hsnCode: item.hsnCode ?? "",
      isService: item.isService,
      hasBatch: item.hasBatch,
      // Left out when it has none: saving then leaves the formula as it is.
      composition: item.composition ? readComposition(item.composition) : undefined,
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

type ItemTab = "overview" | "sales" | "purchases" | "stock" | "batches";

const STATUS_PILL = {
  ok: "bg-success-50 text-success-700",
  low: "bg-warning-50 text-warning-800",
  out: "bg-danger-50 text-danger-700",
} as const;

/** "● In stock" / "Running low" / "Out of stock" beside the item's name. */
function StockPill({ status }: { status: StockStatus }) {
  const { t } = useTranslation("items");
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-caption font-medium", STATUS_PILL[status])}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {status === "ok" ? t("detail.inStockTag") : t(`stockStatus.${status}`)}
    </span>
  );
}

/** A problem with the item, in simple words, and the one thing to do about it. */
function ItemAlert({
  tone,
  text,
  action,
}: {
  tone: "warning" | "danger";
  text: string;
  action?: { label: string; onClick?: () => void; to?: string } | false;
}) {
  return (
    <div
      role="note"
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-body",
        tone === "danger"
          ? "border-danger-200 bg-danger-50 text-danger-800"
          : "border-warning-200 bg-warning-50 text-warning-900",
      )}
    >
      <span className="flex items-center gap-2">
        <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
        {text}
      </span>
      {action &&
        (action.to ? (
          <Button asChild size="sm" variant="outline" className="bg-white">
            <Link to={action.to}>{action.label}</Link>
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="bg-white" onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
    </div>
  );
}

/** The period's headline figures: price, stock, sold and profit (each only for people who may see it). */
function ItemStats({
  item,
  range,
  unit,
  packedStock,
}: {
  item: ItemWithStock;
  range: DateRange;
  unit: string;
  packedStock: string | null;
}) {
  const { t } = useTranslation("items");
  const canSeeCosts = useCan("costs.view");
  const canSeeReports = useCan("reports.view");
  const sold = useItemBills(item.id, "sold", range, canSeeReports);
  const profit = useQuery({
    queryKey: ["items", "profit", item.id, range.start, range.end],
    queryFn: () => window.api.getItemProfitSummary(item.id, range.start, range.end),
    enabled: canSeeCosts,
  });
  const cost = itemCost(item);
  const soldTotal = sold.data && billTotals(sold.data);
  const loading = <Skeleton className="h-7 w-24" />;
  const p = profit.data;
  const cells = [
    <Stat
      key="price"
      tile
      label={t("detail.sellingPrice")}
      value={item.salePrice > 0 ? formatMoney(item.salePrice) : t("detail.notSet")}
      detail={canSeeCosts && !item.isService && cost != null ? t("detail.costIs", { amount: formatMoney(cost) }) : undefined}
    />,
    !item.isService && (
      <Stat
        key="stock"
        tile
        label={t("detail.inStock")}
        value={`${item.currentStock} ${unit}`}
        tone={item.currentStock < 0 ? "negative" : "neutral"}
        detail={
          [packedStock, canSeeCosts && item.stockValue > 0 ? t("detail.worth", { amount: formatMoney(item.stockValue) }) : null]
            .filter(Boolean)
            .join(" · ") || undefined
        }
      />
    ),
    canSeeReports && (
      <Stat
        key="sold"
        tile
        label={t("detail.sold")}
        value={soldTotal ? formatMoney(soldTotal.amount) : loading}
        detail={
          soldTotal
            ? t("detail.qty", { count: soldTotal.units, unit: unit || t("detail.items", { count: soldTotal.units }) })
            : undefined
        }
      />
    ),
    canSeeCosts && (
      <Stat
        key="profit"
        tile
        label={t("detail.profit")}
        value={p ? formatMoney(p.profit) : loading}
        tone={p && p.profit < 0 ? "negative" : "neutral"}
        detail={
          p && p.totalSales > 0 ? t("detail.marginPercent", { percent: Math.round((p.profit / p.totalSales) * 100) }) : undefined
        }
      />
    ),
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-2">
      <StatCard className={cn("grid-cols-2", cells.length > 2 && "lg:grid-cols-4", cells.length === 3 && "lg:grid-cols-3")}>
        {cells}
      </StatCard>
      {p && p.unitsWithEstimatedCost > 0 && (
        <p className="text-caption text-neutral-500" role="note">
          {t("detail.estimatedCostNote", { count: p.unitsWithEstimatedCost })}
        </p>
      )}
    </div>
  );
}

function ItemDetail({ item }: { item: ItemWithStock }) {
  const { t } = useTranslation(["items", "common"]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange());
  const [stockAdjustOpen, setStockAdjustOpen] = React.useState(false);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<ItemWithStock[]>([]);
  const canManageItems = useCan("items.manage");
  const canAdjustStock = useCan("inventory.adjust");
  const canSeeCosts = useCan("costs.view");
  const canSeeReports = useCan("reports.view");
  const canSeePurchases = useCan("purchases.view");
  const canBuy = useCan("purchases.create");

  const { data: categories = [] } = useItemList("categories");
  const { data: brands = [] } = useItemList("brands");
  const { data: units = [] } = useItemList("units");
  const category = categories.find((c) => c.id === item.categoryId);
  const brand = brands.find((b) => b.id === item.brandId);
  const itemPacks = useItemPacks().filter((p) => p.itemId === item.id);
  const unit = units.find((u) => u.id === item.unitId)?.name ?? "";
  const packedStock = packBreakdown(item.currentStock, item.id, unit || null, itemPacks);
  const status = stockStatus(item.currentStock, item.minStockAlert, item.isService);
  const photo = useItemPhoto(item.id);

  const tabs: { value: ItemTab; label: string }[] = [
    { value: "overview", label: t("detail.tabs.overview") },
    canSeeReports && { value: "sales" as const, label: t("detail.tabs.sales") },
    canSeeReports &&
      canSeePurchases &&
      canSeeCosts &&
      !item.isService && { value: "purchases" as const, label: t("detail.tabs.purchases") },
    // A service never moves stock: no stock history.
    !item.isService && { value: "stock" as const, label: t("detail.tabs.stock") },
    !item.isService && item.hasBatch && { value: "batches" as const, label: t("detail.tabs.batches") },
  ].filter((tab): tab is { value: ItemTab; label: string } => !!tab);
  const tab = tabs.find((x) => x.value === params.get("tab"))?.value ?? "overview";
  // Replace, so Back leaves the item instead of walking back through its tabs.
  const openTab = (value: ItemTab) => setParams(value === "overview" ? {} : { tab: value }, { replace: true });

  const noCost = canSeeCosts && !item.isService && itemCost(item) == null;
  const pill = "rounded-full bg-neutral-100 px-2 py-0.5 text-caption text-neutral-700";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          {/* Phones: the top bar has the back arrow. */}
          <span className="max-md:hidden">
            <BackLink to="/items" label={t("items:detail.back")} />
          </span>
          <button
            type="button"
            onClick={photo.change}
            disabled={!canManageItems}
            className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-white text-neutral-400 enabled:hover:border-accent-400"
            title={canManageItems ? t("items:image.change") : undefined}
            aria-label={t("items:image.change")}
          >
            {photo.image ? (
              <img src={`data:image/jpeg;base64,${photo.image}`} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-6 w-6" aria-hidden="true" />
            )}
          </button>
          <div className="min-w-0">
            <h1 className="break-words text-headline text-neutral-900">{item.name}</h1>
            <ItemFormula formula={item.formula} className="block text-body" />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {item.isService ? <ServiceTag /> : <StockPill status={status} />}
              {item.sku && <span className={cn(pill, "font-mono")}>{item.sku}</span>}
              {category && <span className={pill}>{categoryPath(category, categories)}</span>}
              {brand && <span className={pill}>{brand.name}</span>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 max-sm:w-full">
          {canAdjustStock && !item.isService && (
            <Button variant="outline" size="sm" className="max-sm:flex-1" onClick={() => setStockAdjustOpen(true)}>
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
              {t("items:stockInOut")}
            </Button>
          )}
          {canManageItems && (
            <Button size="sm" className="max-sm:flex-1" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {t("items:editItem")}
            </Button>
          )}
          <MoreMenu
            items={[
              canAdjustStock &&
                !item.isService && {
                  label: t("items:transferStock"),
                  icon: ArrowLeftRight,
                  onSelect: () => setTransferOpen(true),
                },
              canManageItems && {
                label: t("items:detail.printLabel"),
                icon: Barcode,
                onSelect: () => navigate("/items/barcode", { state: { itemIds: [item.id] } }),
              },
              canManageItems && { label: t("items:image.change"), icon: ImagePlus, onSelect: photo.change },
              canManageItems && !!photo.image && { label: t("items:image.remove"), icon: ImageOff, onSelect: photo.remove },
              canManageItems && { label: t("items:detail.deleteItem"), icon: Trash2, onSelect: () => setDeleting([item]) },
            ]}
          />
        </div>
      </div>

      {(item.salePrice === 0 || noCost || status !== "ok") && (
        <div className="flex flex-col gap-2">
          {item.salePrice === 0 && (
            <ItemAlert
              tone="warning"
              text={t("items:detail.alerts.noPrice")}
              action={canManageItems && { label: t("items:detail.alerts.addPrice"), onClick: () => setEditOpen(true) }}
            />
          )}
          {noCost && (
            <ItemAlert
              tone="warning"
              text={t("items:detail.alerts.noCost")}
              action={canManageItems && { label: t("items:detail.alerts.addCost"), onClick: () => setEditOpen(true) }}
            />
          )}
          {status !== "ok" && (
            <ItemAlert
              tone={status === "out" ? "danger" : "warning"}
              text={
                status === "out" ? t("items:detail.alerts.out") : t("items:detail.alerts.low", { count: item.currentStock, unit })
              }
              action={canBuy && canSeeReports && { label: t("items:detail.alerts.orderMore"), to: "/items/reorder" }}
            />
          )}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {/* The dates sit at the end of the tab line and set every figure below it. */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 md:border-b md:border-neutral-200">
          <nav
            role="tablist"
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-md:basis-full max-md:border-b max-md:border-neutral-200"
          >
            {tabs.map((x) => (
              <button
                key={x.value}
                type="button"
                role="tab"
                aria-selected={tab === x.value}
                onClick={() => openTab(x.value)}
                className={tabClass(tab === x.value)}
              >
                {x.label}
              </button>
            ))}
          </nav>
          <div className="ms-auto md:pb-2">
            <DateRangeButton range={range} onChange={setRange} />
          </div>
        </div>
        <ItemStats item={item} range={range} unit={unit} packedStock={packedStock} />
        {tab === "overview" && <ItemOverview item={item} range={range} unit={unit} packs={itemPacks} />}
        {tab === "sales" && <ItemBills itemId={item.id} side="sold" range={range} unit={unit} />}
        {tab === "purchases" && <ItemBills itemId={item.id} side="bought" range={range} unit={unit} />}
        {tab === "stock" && <ItemLedgerSection itemId={item.id} />}
        {tab === "batches" && <ItemBatches itemId={item.id} unit={unit} canEdit={canManageItems} />}
      </div>

      <StockAdjustModal open={stockAdjustOpen} itemId={item.id} itemName={item.name} onClose={() => setStockAdjustOpen(false)} />
      <TransferStockModal open={transferOpen} itemId={item.id} onClose={() => setTransferOpen(false)} />
      <EditItemModal open={editOpen} item={item} onClose={() => setEditOpen(false)} />
      <DeleteItemsDialog items={deleting} onClose={() => setDeleting([])} onDone={() => navigate("/items")} />
    </div>
  );
}

function ItemLedgerSection({ itemId }: { itemId: string }) {
  const ledgerQuery = useQuery({
    queryKey: ["items", "ledger", itemId],
    queryFn: () => window.api.getItemLedger(itemId),
  });
  return (
    <QueryView query={ledgerQuery} loading={<SkeletonRows rows={5} columns={5} />}>
      {(rows) => <ItemLedgerTable rows={rows} />}
    </QueryView>
  );
}

function ItemDetailSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <Skeleton className="h-16 w-16 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <SkeletonCard className="h-28" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        <SkeletonCard className="h-56" />
        <SkeletonCard className="h-56" />
      </div>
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
