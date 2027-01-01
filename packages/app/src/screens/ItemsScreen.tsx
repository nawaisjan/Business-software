import * as React from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Package,
  Search,
  Barcode,
  FileSpreadsheet,
  Pencil,
  ArrowLeftRight,
  Tags,
  BadgeCheck,
  Trash2,
  RotateCcw,
  ChevronDown,
  TrendingUp,
} from "lucide-react";
import {
  Button,
  EmptyState,
  DataTable,
  Card,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  SkeletonRows,
  Skeleton,
  Stat,
  STAT_CELL,
  StatCard,
  cn,
  useIsPhone,
  useToast,
} from "@business-suite/ui";
import { RowMenu } from "../components/RowMenu";
import { formatMoney } from "@business-suite/types";
import type { ItemWithStock } from "@business-suite/core";
import { HS_CODE_PATTERN, packBreakdown, stockStatus, stockTotals } from "@business-suite/core/client";
import { csvMoney } from "../lib/csv";
import { downloadTable, type TableFormat } from "../lib/spreadsheet";
import { ExportMenu } from "../components/ExportMenu";
import { MoreMenu, PageHeader } from "../components/PageHeader";
import { ChoiceFilter, RadioChoices, SearchBox, ToolbarFilter } from "../components/ListToolbar";
import { categoryPath, pickerOptions, useItemList } from "../lib/item-lists";
import { useItemPacks } from "../lib/line-packs";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";
import { AddItemModal } from "../components/AddItemModal";
import { DeleteItemsDialog, SetCategoryModal } from "../components/ItemBulkDialogs";
import { useSearchParamAction } from "../lib/use-search-param-action";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { invalidateBusinessData } from "../lib/invalidate";
import { ItemThumb } from "../components/ItemThumb";
import { useItemsTabs } from "../components/ItemsTabs";
import { QueryView } from "../components/QueryStates";
import { MutedTag, ServiceTag } from "../components/ServiceTag";
import { BranchFilter, useBranchView } from "../components/BranchFilter";
import { ItemFormula } from "../components/ItemFormula";

/** Filter values that can't clash with a real id. */
const ANY = " any";
const NONE = " none";

type SortKey = "name" | "stock" | "cost" | "price";
type Sort = { key: SortKey; direction: "asc" | "desc" };
type StockFilter = "all" | "low" | "out";
type View = "active" | "deleted";

const PAGE_SIZES = [25, 50, 100] as const;

const SORT_VALUE: Record<SortKey, (i: ItemWithStock) => number> = {
  name: () => 0,
  stock: (i) => i.currentStock,
  cost: (i) => i.purchasePrice ?? 0,
  price: (i) => i.salePrice,
};

function sortItems(items: ItemWithStock[], { key, direction }: Sort): ItemWithStock[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...items].sort(
    (a, b) =>
      sign * (key === "name" ? a.name.localeCompare(b.name) : SORT_VALUE[key](a) - SORT_VALUE[key](b)) ||
      a.name.localeCompare(b.name),
  );
}

export function ItemsScreen() {
  const { t } = useTranslation(["items", "common"]);
  const canManageItems = useCan("items.manage");
  const canAdjustStock = useCan("inventory.adjust");
  const canSeeCosts = useCan("costs.view");
  const canSeeReports = useCan("reports.view");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const tabs = useItemsTabs();
  const [search, setSearch] = React.useState("");
  const [sort, setSort] = React.useState<Sort>({ key: "name", direction: "asc" });
  const [stockFilter, setStockFilter] = React.useState<StockFilter>("all");
  const [view, setView] = React.useState<View>("active");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState<number>(50);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [addOpen, setAddOpen] = React.useState(false);
  // Opened from the command palette ("Add item"): /items?new=1
  useSearchParamAction("new", () => {
    if (canManageItems) setAddOpen(true);
  });
  const [globalStockAdjustOpen, setGlobalStockAdjustOpen] = React.useState(false);
  const [rowStockAdjustItemId, setRowStockAdjustItemId] = React.useState<string | null>(null);
  const [transferItemId, setTransferItemId] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<ItemWithStock[]>([]);
  const [categorising, setCategorising] = React.useState<string[]>([]);
  const deletedView = view === "deleted";

  const { branchId } = useBranchView();
  const itemsQuery = useQuery({
    queryKey: ["items", search, branchId, view],
    queryFn: () => window.api.listItems(search || undefined, { branchView: true, branchId, deleted: deletedView }),
    // Keep the current rows while the next search loads, so typing doesn't flash a skeleton.
    placeholderData: keepPreviousData,
  });
  const { data: categories = [] } = useItemList("categories");
  const { data: brands = [] } = useItemList("brands");
  const [categoryId, setCategoryId] = React.useState(ANY);
  const [brandId, setBrandId] = React.useState(ANY);
  // A category includes the ones inside it (Grocery → Tea).
  const inCategory = (item: ItemWithStock) =>
    categoryId === ANY ||
    (categoryId === NONE
      ? !item.categoryId
      : item.categoryId === categoryId || categories.some((c) => c.id === item.categoryId && c.parentId === categoryId));
  const inBrand = (item: ItemWithStock) => brandId === ANY || (brandId === NONE ? !item.brandId : item.brandId === brandId);
  const inStock = (item: ItemWithStock) =>
    stockFilter === "all" || stockStatus(item.currentStock, item.minStockAlert, item.isService) === stockFilter;
  // Codes on more than one item (from before codes were checked): a scan finds only the first.
  const sharedCodes = React.useMemo(() => {
    const byCode = new Map<string, number>();
    for (const i of itemsQuery.data ?? [])
      if (i.sku) byCode.set(i.sku.trim().toLowerCase(), (byCode.get(i.sku.trim().toLowerCase()) ?? 0) + 1);
    return new Set([...byCode].filter(([, n]) => n > 1).map(([code]) => code));
  }, [itemsQuery.data]);
  const [showShared, setShowShared] = React.useState(false);
  const sharesCode = (item: ItemWithStock) => !!item.sku && sharedCodes.has(item.sku.trim().toLowerCase());
  // Items FBR would refuse (Settings → FBR links here: /items?hs=missing).
  const [searchParams, setSearchParams] = useSearchParams();
  const missingHs = searchParams.get("hs") === "missing";
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const salesTax = status?.business.salesTaxEnabled ?? false;
  const trackFormula = status?.business.trackFormula ?? false;
  const filtered = (itemsQuery.data ?? []).filter(
    (i) =>
      inCategory(i) &&
      inBrand(i) &&
      inStock(i) &&
      (!showShared || sharesCode(i)) &&
      (!missingHs || !HS_CODE_PATTERN.test(i.hsnCode ?? "")),
  );
  // Items sharing a code sit next to each other.
  const items = showShared
    ? filtered.sort((a, b) => a.sku!.localeCompare(b.sku!, undefined, { sensitivity: "base" }) || a.name.localeCompare(b.name))
    : sortItems(filtered, sort);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = items.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  // Ticked items still in the list (a refresh can drop some).
  const selectedItems = items.filter((i) => selected.has(i.id));

  // A different list: back to page 1, nothing ticked (so an action never hits rows you can't see).
  React.useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [search, branchId, view, categoryId, brandId, stockFilter, pageSize, showShared, missingHs]);

  // The figures count every item, whatever is searched: the same list (and cache) as before a search.
  const summaryQuery = useQuery({
    queryKey: ["items", "", branchId, "active"],
    queryFn: () => window.api.listItems(undefined, { branchView: true, branchId, deleted: false }),
    select: (all) => stockTotals(all.filter((i) => !i.isService)),
  });

  const packs = useItemPacks();
  const { data: units = [] } = useQuery({
    queryKey: ["units"],
    queryFn: () => window.api.listUnits(),
  });
  const unitName = (r: ItemWithStock) => units.find((u) => u.id === r.unitId)?.name ?? null;
  const categoryName = (r: ItemWithStock) => {
    const category = categories.find((c) => c.id === r.categoryId);
    return category ? categoryPath(category, categories) : null;
  };

  const restore = useMutation({
    mutationFn: (ids: string[]) => window.api.restoreItems(ids),
    onSuccess: (count) => {
      invalidateBusinessData(queryClient);
      toast.success(t("items:delete.restored", { count }));
      setSelected(new Set());
    },
    onError: (e) => showError(e),
  });

  function handleExport(format: TableFormat, rows: ItemWithStock[]) {
    downloadTable(
      "items",
      [
        { header: t("items:columns.name"), get: (r: ItemWithStock) => r.name },
        { header: t("items:columns.sku"), get: (r: ItemWithStock) => r.sku ?? "" },
        { header: t("items:columns.category"), get: (r: ItemWithStock) => categoryName(r) ?? "" },
        { header: t("items:columns.unit"), get: (r: ItemWithStock) => unitName(r) ?? "" },
        { header: t("items:columns.availableStock"), get: (r: ItemWithStock) => r.currentStock },
        ...(canSeeCosts ? [{ header: t("items:columns.costPrice"), get: (r: ItemWithStock) => csvMoney(r.purchasePrice) }] : []),
        { header: t("items:columns.sellPrice"), get: (r: ItemWithStock) => csvMoney(r.salePrice) },
        // Filled in a spreadsheet and imported back (FBR needs one per item).
        ...(salesTax ? [{ header: t("items:form.hsCode"), get: (r: ItemWithStock) => r.hsnCode ?? "" }] : []),
        // Same words the import reads back: "Paracetamol 500mg + Caffeine 65mg".
        ...(trackFormula ? [{ header: t("items:formula.title"), get: (r: ItemWithStock) => r.formula ?? "" }] : []),
      ],
      rows,
      format,
    );
  }

  // The Filters menu's sort choices: phones have no column headers to click.
  const sortOptions = [
    { value: "name:asc", label: t("items:sort.name") },
    { value: "stock:desc", label: t("items:sort.stockHighLow") },
    { value: "stock:asc", label: t("items:sort.stockLowHigh") },
    { value: "price:desc", label: t("items:sort.priceHighLow") },
    { value: "price:asc", label: t("items:sort.priceLowHigh") },
  ];
  const changeSort = (key: SortKey, direction: Sort["direction"]) => {
    setSort({ key, direction });
    setPage(1);
  };
  const filterCount = (sort.key !== "name" || sort.direction !== "asc" ? 1 : 0) + (deletedView ? 1 : 0);

  // The two problem figures are also filters: click "Out of stock" to see those items.
  const stockCell = (filter: Exclude<StockFilter, "all">, label: string, count: number) => (
    <button
      type="button"
      aria-pressed={stockFilter === filter}
      onClick={() => setStockFilter(stockFilter === filter ? "all" : filter)}
      className={cn(STAT_CELL, stockFilter === filter && "bg-accent-50 hover:bg-accent-50")}
    >
      <Stat tile label={label} value={count} tone={count > 0 ? "negative" : "neutral"} />
    </button>
  );

  // Phones: on the coloured band, two figures a row (Stat tiles).
  const isPhone = useIsPhone();
  const summaryCard = (
    <QueryView query={summaryQuery} loading={<Skeleton className="h-28 w-full rounded-xl" />} compact>
      {(summary) => (
        <StatCard
          className={canSeeReports ? "max-sm:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4" : "max-sm:grid-cols-3 sm:grid-cols-3"}
        >
          <Stat tile label={t("items:summary.totalItems")} value={summary.totalItems} />
          {canSeeReports && <Stat tile label={t("items:summary.inventoryValue")} value={formatMoney(summary.totalStockValue)} />}
          {stockCell("low", t("items:summary.lowStockAlerts"), summary.lowStockCount)}
          {stockCell("out", t("items:summary.criticalStock"), summary.criticalStockCount)}
        </StatCard>
      )}
    </QueryView>
  );

  const clearFilters = () => {
    setCategoryId(ANY);
    setBrandId(ANY);
    setStockFilter("all");
  };

  const selectionBar = (
    <>
      <span className="font-medium">{t("items:selection.selected", { count: selectedItems.length })}</span>
      {/* Gmail-style: once the whole page is ticked, offer every item in the list. */}
      {selectedItems.length < items.length && pageRows.every((r) => selected.has(r.id)) && (
        <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(items.map((i) => i.id)))}>
          {t("items:selection.selectAll", { count: items.length })}
        </Button>
      )}
      <span className="ms-auto flex flex-wrap items-center gap-2">
        {deletedView ? (
          <Button
            size="sm"
            variant="outline"
            isLoading={restore.isPending}
            onClick={() => restore.mutate(selectedItems.map((i) => i.id))}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="max-sm:sr-only">{t("items:selection.restore")}</span>
          </Button>
        ) : (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate("/items/bulk-edit", { state: { itemIds: selectedItems.map((i) => i.id) } })}
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">{t("items:bulkEdit")}</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => setCategorising(selectedItems.map((i) => i.id))}>
              <Tags className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">{t("items:selection.setCategory")}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate("/items/barcode", { state: { itemIds: selectedItems.map((i) => i.id) } })}
            >
              <Barcode className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">{t("items:selection.printLabels")}</span>
            </Button>
            <ExportMenu onExport={(format) => handleExport(format, selectedItems)} />
            <Button size="sm" variant="destructive" onClick={() => setDeleting(selectedItems)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">{t("common:delete")}</span>
            </Button>
          </>
        )}
      </span>
    </>
  );

  const pageSizeMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm">
          {t("items:table.perPage", { count: pageSize })}
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {PAGE_SIZES.map((size) => (
          <DropdownMenuItem key={size} onSelect={() => setPageSize(size)}>
            {t("items:table.perPage", { count: size })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("items:title")}
        tabs={tabs}
        search={<SearchBox value={search} placeholder={t("items:searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            <BranchFilter />
            {categories.length > 0 && (
              <ChoiceFilter
                label={t("items:form.category")}
                icon={Tags}
                active={categoryId !== ANY}
                value={categoryId}
                onChange={setCategoryId}
                options={[
                  { value: ANY, label: t("items:filters.allCategories") },
                  ...pickerOptions(categories, categoryId, (c) => categoryPath(c, categories)),
                  { value: NONE, label: t("items:filters.noCategory") },
                ]}
              />
            )}
            {brands.length > 0 && (
              <ChoiceFilter
                label={t("items:form.brand")}
                icon={BadgeCheck}
                active={brandId !== ANY}
                value={brandId}
                onChange={setBrandId}
                options={[
                  { value: ANY, label: t("items:filters.allBrands") },
                  ...pickerOptions(brands, brandId),
                  { value: NONE, label: t("items:filters.noBrand") },
                ]}
              />
            )}
            <ToolbarFilter label={t("common:list.filters")} count={filterCount}>
              <RadioChoices
                label={t("items:sort.label")}
                options={sortOptions}
                value={`${sort.key}:${sort.direction}`}
                onChange={(value) => {
                  const [key, direction] = value.split(":") as [SortKey, Sort["direction"]];
                  changeSort(key, direction);
                }}
              />
              {canManageItems && (
                <RadioChoices<View>
                  label={t("items:view.label")}
                  options={[
                    { value: "active", label: t("items:view.active") },
                    { value: "deleted", label: t("items:view.deleted") },
                  ]}
                  value={view}
                  onChange={setView}
                />
              )}
            </ToolbarFilter>
          </>
        }
        actions={
          <>
            <ExportMenu onExport={(format) => handleExport(format, items)} />
            <MoreMenu
              items={[
                canManageItems && { label: t("items:bulkImport"), icon: FileSpreadsheet, to: "/items/bulk-import" },
                canManageItems && { label: t("items:rates.title"), icon: TrendingUp, to: "/items/rates" },
                canManageItems && { label: t("items:bulkEdit"), icon: Pencil, to: "/items/bulk-edit" },
                canManageItems && { label: t("items:barcodeLabels"), icon: Barcode, to: "/items/barcode" },
              ]}
            />
            {canAdjustStock && (
              <Button variant="outline" size="sm" onClick={() => setGlobalStockAdjustOpen(true)}>
                {t("items:stockInOut")}
              </Button>
            )}
          </>
        }
        primary={canManageItems && { label: t("items:addItem"), onClick: () => setAddOpen(true) }}
        summary={summaryCard}
      />

      {!isPhone && summaryCard}

      {!deletedView && (showShared || sharedCodes.size > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-50 px-4 py-2.5 text-body text-warning-800">
          {showShared ? t("items:sharedCodes.showing") : t("items:sharedCodes.banner", { count: sharedCodes.size })}
          <Button variant="ghost" size="sm" onClick={() => setShowShared(!showShared)}>
            {showShared ? t("items:view.backToItems") : t("items:sharedCodes.show")}
          </Button>
        </div>
      )}

      {missingHs && !deletedView && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-50 px-4 py-2.5 text-body text-warning-800">
          {t("items:missingHs.showing", { count: filtered.length })}
          <Button variant="ghost" size="sm" onClick={() => setSearchParams({}, { replace: true })}>
            {t("items:view.backToItems")}
          </Button>
        </div>
      )}

      {deletedView && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-neutral-100 px-4 py-2.5 text-body text-neutral-700">
          {t("items:view.deletedNote")}
          <Button variant="ghost" size="sm" onClick={() => setView("active")}>
            {t("items:view.backToActive")}
          </Button>
        </div>
      )}

      <Card className="p-0">
        <QueryView query={itemsQuery} loading={<SkeletonRows rows={8} columns={6} className="shadow-none ring-0" />}>
          {(data) =>
            items.length === 0 ? (
              <div className="px-4 pb-6">
                {data.length > 0 ? (
                  <EmptyState
                    icon={Search}
                    compact
                    title={t("items:filters.noMatchTitle")}
                    description={t("items:filters.noMatchDescription")}
                    action={
                      <Button variant="outline" onClick={clearFilters}>
                        {t("items:filters.clear")}
                      </Button>
                    }
                  />
                ) : search.trim() !== "" ? (
                  <EmptyState
                    icon={Search}
                    compact
                    title={t("items:noResultsTitle", { search: search.trim() })}
                    description={t("items:noResultsDescription")}
                    action={
                      <Button variant="outline" onClick={() => setSearch("")}>
                        {t("items:clearSearch")}
                      </Button>
                    }
                  />
                ) : deletedView ? (
                  <EmptyState
                    icon={Trash2}
                    compact
                    title={t("items:view.deletedEmptyTitle")}
                    description={t("items:view.deletedEmptyDescription")}
                  />
                ) : (
                  <EmptyState
                    icon={Package}
                    title={t("items:emptyTitle")}
                    description={t("items:emptyDescription")}
                    action={canManageItems ? <Button onClick={() => setAddOpen(true)}>{t("items:addItem")}</Button> : undefined}
                    secondaryAction={
                      canManageItems ? (
                        <Button variant="outline" onClick={() => navigate("/items/bulk-import")}>
                          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                          {t("items:importFromExcel")}
                        </Button>
                      ) : undefined
                    }
                  />
                )}
              </div>
            ) : (
              <DataTable<ItemWithStock>
                className="shadow-none ring-0"
                stickyHeader
                rows={pageRows}
                getRowId={(r) => r.id}
                onRowClick={(r) => navigate(`/items/${r.id}`)}
                sort={{
                  key: sort.key,
                  direction: sort.direction,
                  onChange: (key, direction) => changeSort(key as SortKey, direction),
                }}
                selection={
                  canManageItems
                    ? {
                        selected,
                        onChange: setSelected,
                        bar: selectionBar,
                        selectPageLabel: t("items:selection.selectPage"),
                        selectRowLabel: t("items:selection.selectRow"),
                        clearLabel: t("items:selection.clear"),
                      }
                    : undefined
                }
                pagination={{
                  page: currentPage,
                  pageCount,
                  onPageChange: setPage,
                  summary: t("items:table.showing", {
                    from: (currentPage - 1) * pageSize + 1,
                    to: (currentPage - 1) * pageSize + pageRows.length,
                    total: items.length,
                  }),
                  pageSize: pageSizeMenu,
                  previousLabel: t("items:table.previous"),
                  nextLabel: t("items:table.next"),
                }}
                columns={[
                  {
                    key: "name",
                    sortable: true,
                    header: t("items:columns.item"),
                    render: (r) => (
                      <span className="flex min-w-0 items-center gap-3">
                        <ItemThumb item={r} className="h-9 w-9 rounded-lg text-caption" />
                        <span className="flex min-w-0 flex-col">
                          <span className="flex items-center gap-2 font-medium">
                            <span className="truncate">{r.name}</span>
                            {r.variesByBranch && <MutedTag>{t("items:variesByBranch")}</MutedTag>}
                          </span>
                          <ItemFormula formula={r.formula} className="text-caption" />
                          {r.sku && (
                            <span className="truncate text-caption text-neutral-500">{t("items:skuLine", { sku: r.sku })}</span>
                          )}
                        </span>
                      </span>
                    ),
                    mobileRender: (r) => r.name,
                  },
                  {
                    key: "category",
                    mobile: "hidden",
                    header: t("items:columns.category"),
                    render: (r) => categoryName(r) ?? <span className="text-neutral-400">—</span>,
                  },
                  {
                    key: "stock",
                    sortable: true,
                    mobile: "labelled",
                    header: t("items:columns.stock"),
                    align: "end",
                    mobileRender: (r) => (r.isService ? <ServiceTag /> : <StockQty item={r} unit={unitName(r)} />),
                    render: (r) => {
                      if (r.isService) return <ServiceTag />;
                      const packed = packBreakdown(r.currentStock, r.id, unitName(r), packs);
                      return (
                        <span className="flex flex-col items-end">
                          <StockQty item={r} unit={unitName(r)} />
                          {packed && <span className="text-caption text-neutral-500">{packed}</span>}
                        </span>
                      );
                    },
                  },
                  ...(canSeeCosts
                    ? [
                        {
                          key: "cost",
                          sortable: true,
                          mobile: "hidden" as const,
                          header: t("items:columns.costPrice"),
                          align: "end" as const,
                          render: (r: ItemWithStock) => (
                            <span className="tabular-nums text-neutral-600">
                              {r.purchasePrice != null ? formatMoney(r.purchasePrice) : "—"}
                            </span>
                          ),
                        },
                      ]
                    : []),
                  {
                    key: "price",
                    sortable: true,
                    mobile: "value",
                    header: t("items:columns.sellPrice"),
                    align: "end",
                    render: (r) => <span className="tabular-nums">{formatMoney(r.salePrice)}</span>,
                  },
                  {
                    key: "actions",
                    header: t("items:columns.actions"),
                    align: "end",
                    render: (r) => {
                      const menu = deletedView
                        ? canManageItems && (
                            <DropdownMenuItem onSelect={() => restore.mutate([r.id])}>
                              <RotateCcw className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("items:selection.restore")}
                            </DropdownMenuItem>
                          )
                        : (canAdjustStock || canManageItems) && (
                            <>
                              {canAdjustStock && (
                                <>
                                  <DropdownMenuItem onSelect={() => setRowStockAdjustItemId(r.id)}>
                                    {t("items:stockInOut")}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setTransferItemId(r.id)}>
                                    <ArrowLeftRight className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                                    {t("items:transferStock")}
                                  </DropdownMenuItem>
                                </>
                              )}
                              {canManageItems && (
                                <DropdownMenuItem
                                  onSelect={() => setDeleting([r])}
                                  className="text-danger-600 data-[highlighted]:text-danger-700"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  {t("common:delete")}
                                </DropdownMenuItem>
                              )}
                            </>
                          );
                      return !menu ? null : <RowMenu name={r.name}>{menu}</RowMenu>;
                    },
                  },
                ]}
              />
            )
          }
        </QueryView>
      </Card>

      <AddItemModal open={addOpen} onClose={() => setAddOpen(false)} />
      <StockAdjustModal open={globalStockAdjustOpen} onClose={() => setGlobalStockAdjustOpen(false)} />
      <StockAdjustModal
        open={rowStockAdjustItemId !== null}
        itemId={rowStockAdjustItemId}
        itemName={items.find((i) => i.id === rowStockAdjustItemId)?.name}
        onClose={() => setRowStockAdjustItemId(null)}
      />
      <TransferStockModal open={transferItemId !== null} itemId={transferItemId} onClose={() => setTransferItemId(null)} />
      <DeleteItemsDialog
        items={deleting}
        onClose={() => setDeleting([])}
        onDone={() => (setDeleting([]), setSelected(new Set()))}
      />
      <SetCategoryModal
        itemIds={categorising}
        onClose={() => setCategorising([])}
        onDone={() => (setCategorising([]), setSelected(new Set()))}
      />
    </div>
  );
}

/** "72 pcs" with a red dot when out of stock and an amber one when running low (the word is read out too). */
function StockQty({ item, unit }: { item: ItemWithStock; unit: string | null }) {
  const { t } = useTranslation("items");
  const status = stockStatus(item.currentStock, item.minStockAlert, item.isService);
  return (
    <span className={cn("inline-flex items-center gap-2 tabular-nums", status === "out" && "text-danger-700")}>
      {status !== "ok" && (
        <>
          <span
            aria-hidden="true"
            className={cn("h-2 w-2 rounded-full", status === "out" ? "bg-danger-500" : "bg-warning-500")}
          />
          <span className="sr-only">{t(`stockStatus.${status}`)}</span>
        </>
      )}
      <span dir="ltr">
        {item.currentStock}
        {unit && <span className="ms-1 text-neutral-500">{unit}</span>}
      </span>
    </span>
  );
}
