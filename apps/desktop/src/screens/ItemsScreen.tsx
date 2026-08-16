import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Package,
  Plus,
  Search,
  Barcode,
  FileSpreadsheet,
  Pencil,
  ArrowLeftRight,
  ImagePlus,
  MoreHorizontal,
  Download,
  ArrowUpDown,
} from "lucide-react";
import {
  Button,
  Input,
  Select,
  Modal,
  EmptyState,
  DataTable,
  Card,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  cn,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import {
  createItemSchema,
  type CreateItemInput,
  type CreateCategoryInput,
  type CreateUnitInput,
} from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";
import { exportToCsv } from "../lib/csv";
import { resizeImageDataUrl, dataUrlToBase64 } from "../lib/image";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";

const NEW_OPTION_VALUE = "__new__";

/** A Select with an inline "+ Add new" option at the bottom — creates the row on the
 * fly via onCreate instead of navigating away to a separate management screen. */
function CreatableSelect({
  label,
  value,
  onValueChange,
  options,
  onCreate,
  addNewLabel,
  promptLabel,
}: {
  label: string;
  value?: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  onCreate: (name: string) => Promise<{ id: string }>;
  addNewLabel: string;
  promptLabel: string;
}) {
  const { t } = useTranslation(["items", "common"]);
  const [promptOpen, setPromptOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [isCreating, setIsCreating] = React.useState(false);

  function handleValueChange(next: string) {
    if (next === NEW_OPTION_VALUE) {
      setPromptOpen(true);
      return;
    }
    onValueChange(next);
  }

  async function handleCreate() {
    if (!name.trim()) return;
    setIsCreating(true);
    try {
      const created = await onCreate(name.trim());
      onValueChange(created.id);
      setPromptOpen(false);
      setName("");
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <>
      <Select
        label={label}
        value={value}
        onValueChange={handleValueChange}
        options={[...options, { value: NEW_OPTION_VALUE, label: addNewLabel }]}
      />
      <Modal
        open={promptOpen}
        onOpenChange={setPromptOpen}
        title={addNewLabel}
        footer={
          <>
            <Button variant="outline" onClick={() => setPromptOpen(false)}>
              {t("common:cancel")}
            </Button>
            <Button onClick={handleCreate} isLoading={isCreating}>
              {t("common:save")}
            </Button>
          </>
        }
      >
        <Input label={promptLabel} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Modal>
    </>
  );
}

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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState("");
  const [sortKey, setSortKey] = React.useState<SortKey>("name");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [globalStockAdjustOpen, setGlobalStockAdjustOpen] = React.useState(false);
  const [rowStockAdjustItemId, setRowStockAdjustItemId] = React.useState<string | null>(null);
  const [transferItemId, setTransferItemId] = React.useState<string | null>(null);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["items", search],
    queryFn: () => window.api.listItems(search || undefined),
  });

  const sortedItems = sortItems(items, sortKey);

  const { data: summary } = useQuery({
    queryKey: ["items", "stock-summary"],
    queryFn: () => window.api.getStockSummary(),
  });

  const { data: units = [] } = useQuery({
    queryKey: ["units"],
    queryFn: () => window.api.listUnits(),
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: () => window.api.listCategories(),
  });

  const createCategoryMutation = useMutation({
    mutationFn: (input: CreateCategoryInput) => window.api.createCategory(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["categories"] }),
  });

  const createUnitMutation = useMutation({
    mutationFn: (input: CreateUnitInput) => window.api.createUnit(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });

  const [pendingImage, setPendingImage] = React.useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async (input: CreateItemInput) => {
      const item = await window.api.createItem(input);
      if (pendingImage) {
        await window.api.setItemImage(item.id, dataUrlToBase64(pendingImage));
      }
      return item;
    },
    onSuccess: (item) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-summary"] });
      setModalOpen(false);
      setPendingImage(null);
      navigate(`/items/${item.id}`);
    },
  });

  async function handlePickImage(onPicked: (dataUrl: string) => void) {
    const result = await window.api.pickItemImage();
    if ("cancelled" in result) return;
    const resized = await resizeImageDataUrl(result.dataUrl);
    onPicked(resized);
  }

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateItemInput>({
    resolver: zodResolver(createItemSchema),
    defaultValues: { openingStock: 0 },
  });

  function onOpenChange(open: boolean) {
    setModalOpen(open);
    if (!open) {
      reset({ openingStock: 0 });
      setPendingImage(null);
    }
  }

  function handleExport() {
    exportToCsv(
      "items.csv",
      [
        { header: t("items:columns.name"), get: (r: ItemWithStock) => r.name },
        { header: t("items:columns.sku"), get: (r: ItemWithStock) => r.sku ?? "" },
        { header: t("items:columns.availableStock"), get: (r: ItemWithStock) => r.currentStock },
        { header: t("items:columns.costPrice"), get: (r: ItemWithStock) => formatMoney(r.purchasePrice ?? 0) },
        { header: t("items:columns.sellPrice"), get: (r: ItemWithStock) => formatMoney(r.salePrice) },
      ],
      sortedItems,
    );
  }

  const sortOptions: { value: SortKey; label: string }[] = [
    { value: "name", label: t("items:sort.name") },
    { value: "stockDesc", label: t("items:sort.stockHighLow") },
    { value: "stockAsc", label: t("items:sort.stockLowHigh") },
    { value: "priceDesc", label: t("items:sort.priceHighLow") },
    { value: "priceAsc", label: t("items:sort.priceLowHigh") },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display text-neutral-900">{t("items:title")}</h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGlobalStockAdjustOpen(true)}>
            {t("items:stockInOut")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                {t("items:moreActions")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem asChild>
                <Link to="/items/bulk-import">
                  <FileSpreadsheet className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  {t("items:bulkImport")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/items/bulk-edit">
                  <Pencil className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  {t("items:bulkEdit")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/items/barcode">
                  <Barcode className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  {t("items:barcodeLabels")}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("items:addItem")}
          </Button>
        </div>
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
                aria-hidden="true"
              />
              <Input
                placeholder={t("items:searchPlaceholder")}
                className="w-64 ps-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
                  {t("items:sort.label")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {sortOptions.map((option) => (
                  <DropdownMenuItem
                    key={option.value}
                    onSelect={() => setSortKey(option.value)}
                    className={cn(sortKey === option.value && "bg-accent-50 text-accent-800")}
                  >
                    {option.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("common:export")}
          </Button>
        </div>

        <div className="flex flex-wrap gap-x-10 gap-y-3 px-4 py-4">
          <div>
            <p className="text-caption text-neutral-500">{t("items:summary.totalItems")}</p>
            <p className="mt-1 text-headline font-semibold text-neutral-900">{summary?.totalItems ?? 0}</p>
          </div>
          <div>
            <p className="text-caption text-neutral-500">{t("items:summary.inventoryValue")}</p>
            <p className="mt-1 text-headline font-semibold text-neutral-900">{formatMoney(summary?.totalStockValue ?? 0)}</p>
          </div>
          <div>
            <p className="text-caption text-neutral-500">{t("items:summary.lowStockAlerts")}</p>
            <p
              className={cn(
                "mt-1 text-headline font-semibold",
                summary && summary.lowStockCount > 0 ? "text-danger-600" : "text-neutral-900",
              )}
            >
              {summary?.lowStockCount ?? 0}
            </p>
          </div>
          <div>
            <p className="text-caption text-neutral-500">{t("items:summary.criticalStock")}</p>
            <p
              className={cn(
                "mt-1 text-headline font-semibold",
                summary && summary.criticalStockCount > 0 ? "text-danger-600" : "text-neutral-900",
              )}
            >
              {summary?.criticalStockCount ?? 0}
            </p>
          </div>
        </div>

        {!isLoading && items.length === 0 ? (
          <div className="px-4 pb-6">
            <EmptyState
              icon={Package}
              title={t("items:emptyTitle")}
              description={t("items:emptyDescription")}
              action={<Button onClick={() => setModalOpen(true)}>{t("items:addItem")}</Button>}
            />
          </div>
        ) : (
          <DataTable<ItemWithStock>
            className="rounded-t-none shadow-none ring-0"
            rows={sortedItems}
            getRowId={(r) => r.id}
            onRowClick={(r) => navigate(`/items/${r.id}`)}
            columns={[
              { key: "name", header: t("items:columns.name"), render: (r) => r.name },
              {
                key: "availableStock",
                header: t("items:columns.availableStock"),
                align: "end",
                render: (r) => r.currentStock,
              },
              {
                key: "unit",
                header: t("items:columns.unit"),
                render: (r) => units.find((u) => u.id === r.unitId)?.name ?? "—",
              },
              {
                key: "costPrice",
                header: t("items:columns.costPrice"),
                align: "end",
                render: (r) => formatMoney(r.purchasePrice ?? 0),
              },
              {
                key: "sellPrice",
                header: t("items:columns.sellPrice"),
                align: "end",
                render: (r) => formatMoney(r.salePrice),
              },
              {
                key: "actions",
                header: t("items:columns.actions"),
                align: "end",
                render: (r) => (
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
        )}
      </Card>

      <Modal
        open={modalOpen}
        onOpenChange={onOpenChange}
        title={t("items:addItem")}
        footer={
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSubmit((values) => createMutation.mutate(values))}
              isLoading={createMutation.isPending}
            >
              {t("common:save")}
            </Button>
          </>
        }
      >
        <form
          className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pe-1"
          onSubmit={handleSubmit((values) => createMutation.mutate(values))}
        >
          <Input label={t("items:form.name")} required {...register("name")} error={errors.name?.message} />

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handlePickImage(setPendingImage)}
              className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-400 hover:border-accent-400"
            >
              {pendingImage ? (
                <img src={pendingImage} alt="" className="h-full w-full object-cover" />
              ) : (
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
              )}
            </button>
            <span className="text-caption text-neutral-500">{t("items:image.add")}</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <CreatableSelect
              label={t("items:form.category")}
              value={watch("categoryId")}
              onValueChange={(value) => setValue("categoryId", value)}
              options={categories.map((c) => ({ value: c.id, label: c.name }))}
              onCreate={(name) => createCategoryMutation.mutateAsync({ name })}
              addNewLabel={t("items:form.addNewCategory")}
              promptLabel={t("items:form.category")}
            />
            <CreatableSelect
              label={t("items:form.unit")}
              value={watch("unitId")}
              onValueChange={(value) => setValue("unitId", value)}
              options={units.map((u) => ({ value: u.id, label: u.name }))}
              onCreate={(name) => createUnitMutation.mutateAsync({ name })}
              addNewLabel={t("items:form.addNewUnit")}
              promptLabel={t("items:form.unit")}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t("items:form.salePrice")}
              type="number"
              step="0.01"
              required
              {...register("salePrice", { valueAsNumber: true })}
              error={errors.salePrice?.message}
            />
            <Input
              label={t("items:form.purchasePrice")}
              type="number"
              step="0.01"
              {...register("purchasePrice", { valueAsNumber: true })}
              error={errors.purchasePrice?.message}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t("items:form.wholesalePrice")}
              type="number"
              step="0.01"
              {...register("wholesalePrice", { valueAsNumber: true })}
              error={errors.wholesalePrice?.message}
            />
            <Input
              label={t("items:form.minWholesaleQty")}
              type="number"
              {...register("minWholesaleQty", { valueAsNumber: true })}
              error={errors.minWholesaleQty?.message}
            />
          </div>

          {watch("unitId") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <CreatableSelect
                label={t("items:form.secondaryUnit")}
                value={watch("secondaryUnitId")}
                onValueChange={(value) => setValue("secondaryUnitId", value)}
                options={units.filter((u) => u.id !== watch("unitId")).map((u) => ({ value: u.id, label: u.name }))}
                onCreate={(name) => createUnitMutation.mutateAsync({ name })}
                addNewLabel={t("items:form.addNewUnit")}
                promptLabel={t("items:form.unit")}
              />
              <Input
                label={t("items:form.unitConversionFactor")}
                type="number"
                min={1}
                {...register("unitConversionFactor", { valueAsNumber: true })}
                error={errors.unitConversionFactor?.message}
                hint={t("items:form.unitConversionHint")}
              />
            </div>
          )}

          <Input
            label={t("items:form.openingStock")}
            type="number"
            {...register("openingStock", { valueAsNumber: true })}
            error={errors.openingStock?.message}
          />
        </form>
      </Modal>

      <StockAdjustModal open={globalStockAdjustOpen} onClose={() => setGlobalStockAdjustOpen(false)} />
      <StockAdjustModal
        open={rowStockAdjustItemId !== null}
        itemId={rowStockAdjustItemId}
        onClose={() => setRowStockAdjustItemId(null)}
      />
      <TransferStockModal open={transferItemId !== null} itemId={transferItemId} onClose={() => setTransferItemId(null)} />
    </div>
  );
}
