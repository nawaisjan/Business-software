import * as React from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Package,
  Search,
  Barcode,
  FileSpreadsheet,
  Pencil,
  ArrowLeftRight,
  MoreHorizontal,
  Tags,
  BadgeCheck,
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
  StatCard,
  useIsPhone,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ItemWithStock } from "@business-suite/core";
import { csvMoney } from "../lib/csv";
import { downloadTable, type TableFormat } from "../lib/spreadsheet";
import { ExportMenu } from "../components/ExportMenu";
import { MoreMenu, PageHeader } from "../components/PageHeader";
import { ChoiceFilter, RadioChoices, SearchBox, ToolbarFilter } from "../components/ListToolbar";
import { categoryPath, pickerOptions, useItemList } from "../lib/item-lists";
import { useItemPacks } from "../lib/line-packs";
import { packBreakdown } from "@business-suite/core/client";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";
import { AddItemModal } from "../components/AddItemModal";
import { useSearchParamAction } from "../lib/use-search-param-action";
import { useCan } from "../lib/use-can";
import { useItemsTabs } from "../components/ItemsTabs";
import { QueryView } from "../components/QueryStates";
import { MutedTag, ServiceTag } from "../components/ServiceTag";
import { BranchFilter, useBranchView } from "../components/BranchFilter";

/** Filter values that can't clash with a real id. */
const ANY = " any";
const NONE = " none";

type SortKey = "name" | "stockDesc" | "stockAsc" | "priceDesc" | "priceAsc";

function sortItems(items: ItemWithStock[], sortKey: SortKey): ItemWithStock[] {
  const sorted = [...items];
  switch (sortKey) {
    case "stockDesc":
      return sorted.sort((a, b) => b.currentStock - a.currentStock);
    case "stockAsc":
      return sorted.sort((a, b) => a.currentStock - b.currentStock);
    case "priceDesc":
      return sorted.sort((a, b) => b.salePrice - a.salePrice);
    case "priceAsc":
      return sorted.sort((a, b) => a.salePrice - b.salePrice);
    default:
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export function ItemsScreen() {
  const { t } = useTranslation(["items", "common"]);
  const canManageItems = useCan("items.manage");
  const canAdjustStock = useCan("inventory.adjust");
  const navigate = useNavigate();
  const tabs = useItemsTabs();
  const [search, setSearch] = React.useState("");
  const [sortKey, setSortKey] = React.useState<SortKey>("name");
  const [addOpen, setAddOpen] = React.useState(false);
  // Opened from the command palette ("Add item"): /items?new=1
  useSearchParamAction("new", () => {
    if (canManageItems) setAddOpen(true);
  });
  const [globalStockAdjustOpen, setGlobalStockAdjustOpen] = React.useState(false);
  const [rowStockAdjustItemId, setRowStockAdjustItemId] = React.useState<string | null>(null);
  const [transferItemId, setTransferItemId] = React.useState<string | null>(null);

  const { branchId } = useBranchView();
  const itemsQuery = useQuery({
    queryKey: ["items", search, branchId],
    queryFn: () => window.api.listItems(search || undefined, { branchView: true, branchId }),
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
  const items = (itemsQuery.data ?? []).filter((i) => inCategory(i) && inBrand(i));
  const sortedItems = sortItems(items, sortKey);

  const summaryQuery = useQuery({
    queryKey: ["reports", "stock-summary", branchId],
    queryFn: () => window.api.getStockSummary(branchId),
  });

  const packs = useItemPacks();
  const { data: units = [] } = useQuery({
    queryKey: ["units"],
    queryFn: () => window.api.listUnits(),
  });

  function handleExport(format: TableFormat) {
    downloadTable(
      "items",
      [
        { header: t("items:columns.name"), get: (r: ItemWithStock) => r.name },
        {
          header: t("items:columns.sku"),
          get: (r: ItemWithStock) => r.sku ?? "",
        },
        {
          header: t("items:columns.availableStock"),
          get: (r: ItemWithStock) => r.currentStock,
        },
        {
          header: t("items:columns.costPrice"),
          get: (r: ItemWithStock) => csvMoney(r.purchasePrice),
        },
        {
          header: t("items:columns.sellPrice"),
          get: (r: ItemWithStock) => csvMoney(r.salePrice),
        },
      ],
      sortedItems,
      format,
    );
  }

  const sortOptions: { value: SortKey; label: string }[] = [
    { value: "name", label: t("items:sort.name") },
    { value: "stockDesc", label: t("items:sort.stockHighLow") },
    { value: "stockAsc", label: t("items:sort.stockLowHigh") },
    { value: "priceDesc", label: t("items:sort.priceHighLow") },
    { value: "priceAsc", label: t("items:sort.priceLowHigh") },
  ];

  // Phones: on the coloured band, two figures a row (Stat tiles).
  const isPhone = useIsPhone();
  const summaryCard = (
    <QueryView query={summaryQuery} loading={<Skeleton className="h-28 w-full rounded-xl" />} compact>
      {(summary) => (
        <StatCard className="max-sm:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4">
          <Stat tile label={t("items:summary.totalItems")} value={summary.totalItems} />
          <Stat tile label={t("items:summary.inventoryValue")} value={formatMoney(summary.totalStockValue)} />
          <Stat
            tile
            label={t("items:summary.lowStockAlerts")}
            value={summary.lowStockCount}
            tone={summary.lowStockCount > 0 ? "negative" : "neutral"}
          />
          <Stat
            tile
            label={t("items:summary.criticalStock")}
            value={summary.criticalStockCount}
            tone={summary.criticalStockCount > 0 ? "negative" : "neutral"}
          />
        </StatCard>
      )}
    </QueryView>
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
            <ToolbarFilter label={t("common:list.filters")} count={sortKey !== "name" ? 1 : 0}>
              <RadioChoices label={t("items:sort.label")} options={sortOptions} value={sortKey} onChange={setSortKey} />
            </ToolbarFilter>
          </>
        }
        actions={
          <>
            <ExportMenu onExport={handleExport} />
            <MoreMenu
              items={[
                canManageItems && {
                  label: t("items:bulkImport"),
                  icon: FileSpreadsheet,
                  to: "/items/bulk-import",
                },
                canManageItems && {
                  label: t("items:bulkEdit"),
                  icon: Pencil,
                  to: "/items/bulk-edit",
                },
                canManageItems && {
                  label: t("items:barcodeLabels"),
                  icon: Barcode,
                  to: "/items/barcode",
                },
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

      <Card className="p-0">
        <QueryView query={itemsQuery} loading={<SkeletonRows rows={8} columns={6} className="shadow-none ring-0" />}>
          {(data) =>
            sortedItems.length === 0 ? (
              <div className="px-4 pb-6">
                {data.length > 0 ? (
                  <EmptyState
                    icon={Search}
                    compact
                    title={t("items:filters.noMatchTitle")}
                    description={t("items:filters.noMatchDescription")}
                    action={
                      <Button
                        variant="outline"
                        onClick={() => {
                          setCategoryId(ANY);
                          setBrandId(ANY);
                        }}
                      >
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
                rows={sortedItems}
                getRowId={(r) => r.id}
                onRowClick={(r) => navigate(`/items/${r.id}`)}
                columns={[
                  {
                    key: "name",
                    header: t("items:columns.name"),
                    render: (r) =>
                      r.variesByBranch ? (
                        <span className="flex items-center gap-2">
                          {r.name}
                          <MutedTag>{t("items:variesByBranch")}</MutedTag>
                        </span>
                      ) : (
                        r.name
                      ),
                  },
                  {
                    key: "availableStock",
                    mobile: "labelled",
                    mobileRender: (r) => (r.isService ? <ServiceTag /> : r.currentStock),
                    header: t("items:columns.availableStock"),
                    align: "end",
                    render: (r) => {
                      if (r.isService) return <ServiceTag />;
                      const packed = packBreakdown(
                        r.currentStock,
                        r.id,
                        units.find((u) => u.id === r.unitId)?.name ?? null,
                        packs,
                      );
                      return (
                        <span className="flex flex-col items-end">
                          {r.currentStock}
                          {packed && <span className="text-caption text-neutral-500">{packed}</span>}
                        </span>
                      );
                    },
                  },
                  {
                    key: "unit",
                    mobile: "hidden",
                    header: t("items:columns.unit"),
                    render: (r) => units.find((u) => u.id === r.unitId)?.name ?? "—",
                  },
                  {
                    key: "costPrice",
                    mobile: "labelled",
                    header: t("items:columns.costPrice"),
                    align: "end",
                    render: (r) => formatMoney(r.purchasePrice ?? 0),
                  },
                  {
                    key: "sellPrice",
                    mobile: "value",
                    header: t("items:columns.sellPrice"),
                    align: "end",
                    render: (r) => formatMoney(r.salePrice),
                  },
                  {
                    key: "actions",
                    header: t("items:columns.actions"),
                    align: "end",
                    render: (r) =>
                      !canAdjustStock ? null : (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              onClick={(e) => e.stopPropagation()}
                              className="rounded-full p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                              aria-label={t("items:columns.actions")}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setRowStockAdjustItemId(r.id)}>
                              {t("items:stockInOut")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setTransferItemId(r.id)}>
                              <ArrowLeftRight className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                              {t("items:transferStock")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ),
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
    </div>
  );
}
