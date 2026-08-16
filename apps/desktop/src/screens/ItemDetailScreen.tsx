import * as React from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowLeftRight, FileText, ImagePlus, ImageOff, Package, Pencil } from "lucide-react";
import { Button, Card, DataTable, EmptyState, Input, Modal, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import {
  updateItemSchema,
  type UpdateItemInput,
  type CreateCategoryInput,
  type CreateUnitInput,
} from "@business-suite/core/client";
import type { ItemLedgerRow, ItemWithStock } from "@business-suite/core";
import type { Category, Unit } from "@business-suite/db";
import {
  formatDateLabel,
  getThisMonthRange,
  dateInputValue,
  parseDateInputStart,
  parseDateInputEnd,
  type DateRange,
} from "../lib/date-range";
import { resizeImageDataUrl, dataUrlToBase64 } from "../lib/image";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { TransferStockModal } from "../components/TransferStockModal";
import { CreatableSelect } from "../components/CreatableSelect";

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

function EditItemModal({
  open,
  item,
  categories,
  units,
  onClose,
}: {
  open: boolean;
  item: ItemWithStock;
  categories: Category[];
  units: Unit[];
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();

  const createCategoryMutation = useMutation({
    mutationFn: (input: CreateCategoryInput) => window.api.createCategory(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["categories"] }),
  });

  const createUnitMutation = useMutation({
    mutationFn: (input: CreateUnitInput) => window.api.createUnit(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<UpdateItemInput>({
    resolver: zodResolver(updateItemSchema),
    values: {
      name: item.name,
      categoryId: item.categoryId ?? undefined,
      unitId: item.unitId ?? undefined,
      secondaryUnitId: item.secondaryUnitId ?? undefined,
      unitConversionFactor: item.unitConversionFactor ?? undefined,
      salePrice: item.salePrice / 100,
      purchasePrice: item.purchasePrice != null ? item.purchasePrice / 100 : undefined,
      wholesalePrice: item.wholesalePrice != null ? item.wholesalePrice / 100 : undefined,
      minWholesaleQty: item.minWholesaleQty ?? undefined,
      minStockAlert: item.minStockAlert ?? undefined,
    },
  });

  const mutation = useMutation({
    mutationFn: (values: UpdateItemInput) => window.api.updateItem(item.id, values),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-summary"] });
      onClose();
    },
  });

  function handleClose() {
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("items:editItem")}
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
      <form
        className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pe-1"
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
      >
        <Input label={t("items:form.name")} required {...register("name")} error={errors.name?.message} />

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
          label={t("items:form.minStockAlert")}
          type="number"
          {...register("minStockAlert", { valueAsNumber: true })}
          error={errors.minStockAlert?.message}
          hint={t("items:form.minStockAlertHint")}
        />
      </form>
    </Modal>
  );
}

export function ItemDetailScreen() {
  const { itemId } = useParams<{ itemId: string }>();
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const [stockAdjustOpen, setStockAdjustOpen] = React.useState(false);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [profitRange, setProfitRange] = React.useState<DateRange>(getThisMonthRange());

  const { data: items = [] } = useQuery({
    queryKey: ["items"],
    queryFn: () => window.api.listItems(),
  });
  const item = items.find((i) => i.id === itemId);

  const { data: stockByWarehouse = [] } = useQuery({
    queryKey: ["items", "stock-by-warehouse", itemId],
    queryFn: () => window.api.getItemStockByWarehouse(itemId!),
    enabled: !!itemId,
  });

  const { data: ledger = [] } = useQuery({
    queryKey: ["items", "ledger", itemId],
    queryFn: () => window.api.getItemLedger(itemId!),
    enabled: !!itemId,
  });

  const { data: itemImage } = useQuery({
    queryKey: ["items", "image", itemId],
    queryFn: () => window.api.getItemImage(itemId!),
    enabled: !!itemId,
  });

  const { data: categories = [] } = useQuery({ queryKey: ["categories"], queryFn: () => window.api.listCategories() });
  const { data: units = [] } = useQuery({ queryKey: ["units"], queryFn: () => window.api.listUnits() });

  const { data: profit } = useQuery({
    queryKey: ["items", "profit", itemId, profitRange.start, profitRange.end],
    queryFn: () => window.api.getItemProfitSummary(itemId!, profitRange.start, profitRange.end),
    enabled: !!itemId,
  });

  const changeImageMutation = useMutation({
    mutationFn: (image: string | null) => window.api.setItemImage(itemId!, image),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["items", "image", itemId] }),
  });

  async function handlePickImage(onPicked: (dataUrl: string) => void) {
    const result = await window.api.pickItemImage();
    if ("cancelled" in result) return;
    const resized = await resizeImageDataUrl(result.dataUrl);
    onPicked(resized);
  }

  if (!item) {
    return (
      <div className="flex flex-col gap-4">
        <Link
          to="/items"
          className="flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-body text-neutral-600 hover:bg-neutral-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("items:detail.back")}
        </Link>
        <EmptyState icon={Package} title={t("items:selectItemTitle")} description={t("items:selectItemDescription")} />
      </div>
    );
  }

  const stockValue = item.currentStock * (item.purchasePrice ?? 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/items"
            aria-label={t("items:detail.back")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => handlePickImage((dataUrl) => changeImageMutation.mutate(dataUrlToBase64(dataUrl)))}
            className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-400 hover:border-accent-400"
            title={t("items:image.change")}
          >
            {itemImage ? (
              <img src={`data:image/jpeg;base64,${itemImage}`} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-display text-neutral-900">{item.name}</h1>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                aria-label={t("items:editItem")}
                className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {item.sku && (
              <p className="text-caption text-neutral-400">
                <span>{t("items:columns.sku")}</span> <span className="font-mono text-neutral-500">{item.sku}</span>
              </p>
            )}
            {itemImage && (
              <button
                type="button"
                onClick={() => changeImageMutation.mutate(null)}
                className="mt-0.5 flex items-center gap-1 text-caption text-danger-600 hover:underline"
              >
                <ImageOff className="h-3 w-3" aria-hidden="true" />
                {t("items:image.remove")}
              </button>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setStockAdjustOpen(true)}>
            {t("items:stockInOut")}
          </Button>
          <Button variant="outline" onClick={() => setTransferOpen(true)}>
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            {t("items:transferStock")}
          </Button>
        </div>
      </div>

      {(item.categoryId || item.unitId) && (
        <div className="flex gap-6 text-caption text-neutral-500">
          {item.categoryId && (
            <span>
              {t("items:form.category")}:{" "}
              <span className="text-neutral-800">{categories.find((c) => c.id === item.categoryId)?.name ?? "—"}</span>
            </span>
          )}
          {item.unitId && (
            <span>
              {t("items:form.unit")}:{" "}
              <span className="text-neutral-800">
                {units.find((u) => u.id === item.unitId)?.name ?? "—"}
                {item.secondaryUnitId && item.unitConversionFactor
                  ? ` (1 ${units.find((u) => u.id === item.unitId)?.name ?? ""} = ${item.unitConversionFactor} ${units.find((u) => u.id === item.secondaryUnitId)?.name ?? ""})`
                  : ""}
              </span>
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="text-headline text-neutral-900">{t("items:detail.itemDetails")}</h3>
          <p className="mt-3 text-display font-semibold text-neutral-900">{formatMoney(item.salePrice)}</p>
          <p className="text-caption text-neutral-500">{t("items:detail.sellingPrice")}</p>
          <div className="mt-3 flex flex-col divide-y divide-neutral-100 border-t border-neutral-100">
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.costPrice")}</span>
              <span className="text-body font-medium text-neutral-900">{formatMoney(item.purchasePrice ?? 0)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.availableStock")}</span>
              <span className="text-body font-medium text-neutral-900">{item.currentStock}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.stockValue")}</span>
              <span className="text-body font-medium text-neutral-900">{formatMoney(stockValue)}</span>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-headline text-neutral-900">{t("items:detail.profitTracker")}</h3>
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={dateInputValue(profitRange.start)}
                onChange={(e) => setProfitRange((r) => ({ ...r, start: parseDateInputStart(e.target.value) }))}
                aria-label={t("items:detail.dateFrom")}
                className="h-8 rounded border border-neutral-300 px-2 text-caption"
              />
              <span className="text-caption text-neutral-400">–</span>
              <input
                type="date"
                value={dateInputValue(profitRange.end - 1)}
                onChange={(e) => setProfitRange((r) => ({ ...r, end: parseDateInputEnd(e.target.value) }))}
                aria-label={t("items:detail.dateTo")}
                className="h-8 rounded border border-neutral-300 px-2 text-caption"
              />
            </div>
          </div>
          <p
            className={cn(
              "mt-3 text-display font-semibold",
              (profit?.profit ?? 0) >= 0 ? "text-neutral-900" : "text-danger-600",
            )}
          >
            {formatMoney(profit?.profit ?? 0)}
          </p>
          <p className="text-caption text-neutral-500">{t("items:detail.profit")}</p>
          <div className="mt-3 flex flex-col divide-y divide-neutral-100 border-t border-neutral-100">
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.unitsSold")}</span>
              <span className="text-body font-medium text-neutral-900">{profit?.unitsSold ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.totalCost")}</span>
              <span className="text-body font-medium text-neutral-900">{formatMoney(profit?.totalCost ?? 0)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-body text-neutral-600">{t("items:detail.totalSales")}</span>
              <span className="text-body font-medium text-neutral-900">{formatMoney(profit?.totalSales ?? 0)}</span>
            </div>
          </div>
        </Card>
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
            <span className="text-body font-semibold text-neutral-900">{item.currentStock}</span>
          </div>
        </div>
      </Card>

      <div>
        <h3 className="mb-2 text-headline text-neutral-900">{t("items:ledger.title")}</h3>
        <ItemLedgerTable rows={ledger} />
      </div>

      <StockAdjustModal open={stockAdjustOpen} itemId={itemId ?? null} onClose={() => setStockAdjustOpen(false)} />
      <TransferStockModal open={transferOpen} itemId={itemId ?? null} onClose={() => setTransferOpen(false)} />
      <EditItemModal
        open={editOpen}
        item={item}
        categories={categories}
        units={units}
        onClose={() => setEditOpen(false)}
      />
    </div>
  );
}
