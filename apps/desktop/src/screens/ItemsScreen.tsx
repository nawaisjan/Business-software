import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Package,
  Plus,
  Search,
  Barcode,
  FileSpreadsheet,
  Pencil,
  ArrowLeftRight,
  ArrowDownCircle,
  ArrowUpCircle,
  FileText,
  ImagePlus,
  ImageOff,
  MoreHorizontal,
} from "lucide-react";
import {
  Button,
  Input,
  Select,
  Modal,
  Drawer,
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
  type TransferStockInput,
  type AdjustItemStockInput,
  type CreateCategoryInput,
  type CreateUnitInput,
} from "@business-suite/core/client";
import type { ItemWithStock, ItemLedgerRow } from "@business-suite/core";
import type { Category, Unit } from "@business-suite/db";
import { formatDateLabel } from "../lib/date-range";
import { resizeImageDataUrl, dataUrlToBase64 } from "../lib/image";

const LEDGER_REASON_KEYS: Record<string, string> = {
  opening_stock: "openingStock",
  sale: "sale",
  purchase: "purchase",
  sale_return: "saleReturn",
  purchase_return: "purchaseReturn",
  manual_adjustment: "manualAdjustment",
  transfer_in: "transferIn",
  transfer_out: "transferOut",
};

function ItemLedgerTable({ rows }: { rows: ItemLedgerRow[] }) {
  const { t } = useTranslation(["items", "common"]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title={t("items:ledger.emptyTitle")}
        description={t("items:ledger.emptyDescription")}
      />
    );
  }

  return (
    <DataTable<ItemLedgerRow>
      rows={rows}
      getRowId={(r) => r.id}
      columns={[
        { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
        {
          key: "reason",
          header: t("items:ledger.type"),
          render: (r) => t(`items:ledger.reasons.${LEDGER_REASON_KEYS[r.reason] ?? "manualAdjustment"}`),
        },
        { key: "warehouse", header: t("items:ledger.warehouse"), render: (r) => r.warehouseName },
        {
          key: "qty",
          header: t("items:ledger.qty"),
          align: "end",
          render: (r) => (
            <span className={r.changeQty >= 0 ? "text-success-600" : "text-danger-600"}>
              {r.changeQty >= 0 ? "+" : ""}
              {r.changeQty}
            </span>
          ),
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

interface TransferFormValues {
  fromWarehouseId: string;
  toWarehouseId: string;
  qty: number;
}

function TransferStockModal({
  open,
  itemId,
  onClose,
}: {
  open: boolean;
  itemId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const [sameWarehouseError, setSameWarehouseError] = React.useState(false);

  const { data: warehouses = [] } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => window.api.listWarehouses(),
    enabled: open,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<TransferFormValues>();

  const mutation = useMutation({
    mutationFn: (values: TransferFormValues) =>
      window.api.transferStock({ ...values, itemId: itemId!, date: Date.now() } as TransferStockInput),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-by-warehouse", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "ledger", itemId] });
      reset();
      onClose();
    },
  });

  function handleClose() {
    reset();
    setSameWarehouseError(false);
    onClose();
  }

  function submit(values: TransferFormValues) {
    if (values.fromWarehouseId === values.toWarehouseId) {
      setSameWarehouseError(true);
      return;
    }
    setSameWarehouseError(false);
    mutation.mutate(values);
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("items:transferStock")}
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={mutation.isPending} onClick={handleSubmit(submit)}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit(submit)}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("items:transfer.from")}
            required
            value={watch("fromWarehouseId")}
            onValueChange={(value) => setValue("fromWarehouseId", value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
          <Select
            label={t("items:transfer.to")}
            required
            value={watch("toWarehouseId")}
            onValueChange={(value) => setValue("toWarehouseId", value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
        </div>
        {sameWarehouseError && (
          <p role="alert" className="text-caption text-danger-600">
            {t("items:transfer.sameWarehouseError")}
          </p>
        )}
        <Input
          label={t("items:transfer.qty")}
          type="number"
          min={1}
          required
          {...register("qty", { valueAsNumber: true, required: true, min: 1 })}
          error={errors.qty?.message}
        />
      </form>
    </Modal>
  );
}

interface StockAdjustFormValues {
  warehouseId: string;
  qty: number;
}

function StockAdjustDrawer({
  direction,
  itemId,
  onClose,
}: {
  direction: "in" | "out" | null;
  itemId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();

  const { data: warehouses = [] } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => window.api.listWarehouses(),
    enabled: direction !== null,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<StockAdjustFormValues>();

  const mutation = useMutation({
    mutationFn: (values: StockAdjustFormValues) =>
      window.api.adjustItemStock({ ...values, itemId: itemId!, direction: direction!, date: Date.now() } as AdjustItemStockInput),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-by-warehouse", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "ledger", itemId] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-summary"] });
      reset();
      onClose();
    },
  });

  function handleClose() {
    reset();
    onClose();
  }

  return (
    <Drawer
      open={direction !== null}
      onOpenChange={(o) => !o && handleClose()}
      title={direction === "in" ? t("items:stockIn") : t("items:stockOut")}
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={mutation.isPending} onClick={handleSubmit((v) => mutation.mutate(v))}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
        <Select
          label={t("items:transfer.warehouse")}
          required
          value={watch("warehouseId")}
          onValueChange={(value) => setValue("warehouseId", value)}
          options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
        />
        <Input
          label={t("items:transfer.qty")}
          type="number"
          min={1}
          required
          {...register("qty", { valueAsNumber: true, required: true, min: 1 })}
          error={errors.qty?.message}
        />
      </form>
    </Drawer>
  );
}

export function ItemsScreen() {
  const { t } = useTranslation(["items", "common"]);
  const [search, setSearch] = React.useState("");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [selectedItemId, setSelectedItemId] = React.useState<string | null>(null);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [adjustDirection, setAdjustDirection] = React.useState<"in" | "out" | null>(null);
  const queryClient = useQueryClient();

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["items", search],
    queryFn: () => window.api.listItems(search || undefined),
  });

  const { data: summary } = useQuery({
    queryKey: ["items", "stock-summary"],
    queryFn: () => window.api.getStockSummary(),
  });

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;

  const { data: stockByWarehouse = [] } = useQuery({
    queryKey: ["items", "stock-by-warehouse", selectedItemId],
    queryFn: () => window.api.getItemStockByWarehouse(selectedItemId!),
    enabled: !!selectedItemId,
  });

  const { data: ledger = [] } = useQuery({
    queryKey: ["items", "ledger", selectedItemId],
    queryFn: () => window.api.getItemLedger(selectedItemId!),
    enabled: !!selectedItemId,
  });

  const { data: itemImage } = useQuery({
    queryKey: ["items", "image", selectedItemId],
    queryFn: () => window.api.getItemImage(selectedItemId!),
    enabled: !!selectedItemId,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: () => window.api.listCategories(),
  });

  const { data: units = [] } = useQuery({
    queryKey: ["units"],
    queryFn: () => window.api.listUnits(),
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
      queryClient.invalidateQueries({ queryKey: ["items", "image", item.id] });
      setModalOpen(false);
      setSelectedItemId(item.id);
      setPendingImage(null);
    },
  });

  const changeImageMutation = useMutation({
    mutationFn: (image: string | null) => window.api.setItemImage(selectedItemId!, image),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items", "image", selectedItemId] });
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

  return (
    <div className="flex h-full flex-col gap-4">
      <Card className="p-0">
        <div className="grid grid-cols-2 divide-x divide-y divide-neutral-100 rtl:divide-x-reverse sm:grid-cols-4 sm:divide-y-0">
          <div className="p-4">
            <p className="text-caption text-neutral-500">{t("items:summary.totalItems")}</p>
            <p className="mt-1 text-headline font-semibold text-neutral-900">{summary?.totalItems ?? 0}</p>
          </div>
          <div className="p-4">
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
          <div className="p-4">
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
          <div className="p-4">
            <p className="text-caption text-neutral-500">{t("items:summary.inventoryValue")}</p>
            <p className="mt-1 text-headline font-semibold text-neutral-900">
              {formatMoney(summary?.totalStockValue ?? 0)}
            </p>
          </div>
        </div>
      </Card>

      <div className="flex flex-1 gap-6 overflow-hidden">
      <div className="flex w-80 shrink-0 flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-display text-neutral-900">{t("items:title")}</h1>
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t("items:moreActions")}>
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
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

        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <Input
            placeholder={t("items:searchPlaceholder")}
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {!isLoading && items.length === 0 ? (
          <EmptyState
            icon={Package}
            title={t("items:emptyTitle")}
            description={t("items:emptyDescription")}
            action={<Button onClick={() => setModalOpen(true)}>{t("items:addItem")}</Button>}
          />
        ) : (
          <div className="flex-1 overflow-y-auto rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5">
            {items.map((item) => {
              const threshold = item.minStockAlert ?? 5;
              const isCritical = item.currentStock <= 0;
              const isLow = !isCritical && item.currentStock <= threshold;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedItemId(item.id)}
                  className={cn(
                    "flex w-full items-center justify-between border-t border-neutral-100 px-4 py-3 text-start transition-colors first:border-t-0 hover:bg-neutral-50",
                    selectedItemId === item.id && "bg-accent-50 hover:bg-accent-50",
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate text-body font-medium text-neutral-900">{item.name}</div>
                    <div className={cn("text-caption", isCritical ? "text-danger-600" : isLow ? "text-danger-500" : "text-neutral-500")}>
                      {t("items:columns.stock")}: {item.currentStock}
                    </div>
                  </div>
                  <span className="shrink-0 text-body font-medium text-neutral-900">{formatMoney(item.salePrice)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {!selectedItem ? (
          <EmptyState
            icon={Package}
            title={t("items:selectItemTitle")}
            description={t("items:selectItemDescription")}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-neutral-200 pb-4">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() =>
                    handlePickImage((dataUrl) => changeImageMutation.mutate(dataUrlToBase64(dataUrl)))
                  }
                  className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-400 hover:border-accent-400"
                  title={t("items:image.change")}
                >
                  {itemImage ? (
                    <img src={`data:image/jpeg;base64,${itemImage}`} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus className="h-6 w-6" aria-hidden="true" />
                  )}
                </button>
                <div>
                  <h2 className="text-headline text-neutral-900">{selectedItem.name}</h2>
                  {selectedItem.sku && (
                    <p className="text-caption text-neutral-400">
                      <span className="text-neutral-400">{t("items:columns.sku")}</span>{" "}
                      <span className="font-mono text-neutral-500">{selectedItem.sku}</span>
                    </p>
                  )}
                  {itemImage && (
                    <button
                      type="button"
                      onClick={() => changeImageMutation.mutate(null)}
                      className="mt-1 flex items-center gap-1 text-caption text-danger-600 hover:underline"
                    >
                      <ImageOff className="h-3 w-3" aria-hidden="true" />
                      {t("items:image.remove")}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex gap-6 text-end">
                <div>
                  <p className="text-caption text-neutral-500">{t("items:columns.salePrice")}</p>
                  <p className="text-body font-semibold text-neutral-900">{formatMoney(selectedItem.salePrice)}</p>
                </div>
                <div>
                  <p className="text-caption text-neutral-500">{t("items:form.purchasePrice")}</p>
                  <p className="text-body font-semibold text-neutral-900">
                    {formatMoney(selectedItem.purchasePrice ?? 0)}
                  </p>
                </div>
                {selectedItem.wholesalePrice != null && (
                  <div>
                    <p className="text-caption text-neutral-500">{t("items:form.wholesalePrice")}</p>
                    <p className="text-body font-semibold text-neutral-900">
                      {formatMoney(selectedItem.wholesalePrice)}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {(selectedItem.categoryId || selectedItem.unitId) && (
              <div className="flex gap-6 text-caption text-neutral-500">
                {selectedItem.categoryId && (
                  <span>
                    {t("items:form.category")}:{" "}
                    <span className="text-neutral-800">
                      {categories.find((c) => c.id === selectedItem.categoryId)?.name ?? "—"}
                    </span>
                  </span>
                )}
                {selectedItem.unitId && (
                  <span>
                    {t("items:form.unit")}:{" "}
                    <span className="text-neutral-800">
                      {units.find((u) => u.id === selectedItem.unitId)?.name ?? "—"}
                      {selectedItem.secondaryUnitId && selectedItem.unitConversionFactor
                        ? ` (1 ${units.find((u) => u.id === selectedItem.unitId)?.name ?? ""} = ${selectedItem.unitConversionFactor} ${units.find((u) => u.id === selectedItem.secondaryUnitId)?.name ?? ""})`
                        : ""}
                    </span>
                  </span>
                )}
              </div>
            )}

            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setAdjustDirection("in")}>
                <ArrowDownCircle className="h-4 w-4 text-success-600" aria-hidden="true" />
                {t("items:stockIn")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setAdjustDirection("out")}>
                <ArrowUpCircle className="h-4 w-4 text-danger-600" aria-hidden="true" />
                {t("items:stockOut")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setTransferOpen(true)}>
                <ArrowLeftRight className="h-4 w-4 text-neutral-500" aria-hidden="true" />
                {t("items:transferStock")}
              </Button>
            </div>

            <Card>
              <h3 className="mb-3 text-headline text-neutral-900">{t("items:stockByWarehouse")}</h3>
              <div className="flex flex-col divide-y divide-neutral-100">
                {stockByWarehouse.map((row) => (
                  <div key={row.warehouseId} className="flex items-center justify-between py-2">
                    <span className="text-body text-neutral-700">{row.warehouseName}</span>
                    <span className="text-body font-medium text-neutral-900">{row.stock}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2">
                  <span className="text-body font-semibold text-neutral-900">{t("common:total")}</span>
                  <span className="text-body font-semibold text-neutral-900">{selectedItem.currentStock}</span>
                </div>
              </div>
            </Card>

            <div>
              <h3 className="mb-2 text-headline text-neutral-900">{t("items:ledger.title")}</h3>
              <ItemLedgerTable rows={ledger} />
            </div>
          </div>
        )}
      </div>
      </div>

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

      <TransferStockModal open={transferOpen} itemId={selectedItemId} onClose={() => setTransferOpen(false)} />
      <StockAdjustDrawer direction={adjustDirection} itemId={selectedItemId} onClose={() => setAdjustDirection(null)} />
    </div>
  );
}
