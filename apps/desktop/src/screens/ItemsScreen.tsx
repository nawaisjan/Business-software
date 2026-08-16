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
  AlertTriangle,
  OctagonAlert,
  Wallet,
} from "lucide-react";
import { Button, Input, Select, Modal, Drawer, EmptyState, DataTable, Card, MetricCard, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import {
  createItemSchema,
  type CreateItemInput,
  type TransferStockInput,
  type AdjustItemStockInput,
} from "@business-suite/core/client";
import type { ItemWithStock, ItemLedgerRow } from "@business-suite/core";
import { formatDateLabel } from "../lib/date-range";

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

  const createMutation = useMutation({
    mutationFn: (input: CreateItemInput) => window.api.createItem(input),
    onSuccess: (item) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["items", "stock-summary"] });
      setModalOpen(false);
      setSelectedItemId(item.id);
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateItemInput>({
    resolver: zodResolver(createItemSchema),
    defaultValues: { openingStock: 0 },
  });

  function onOpenChange(open: boolean) {
    setModalOpen(open);
    if (!open) reset({ openingStock: 0 });
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={t("items:summary.totalItems")} value={String(summary?.totalItems ?? 0)} icon={Package} />
        <MetricCard
          label={t("items:summary.lowStockAlerts")}
          value={String(summary?.lowStockCount ?? 0)}
          icon={AlertTriangle}
          tone={summary && summary.lowStockCount > 0 ? "negative" : "neutral"}
        />
        <MetricCard
          label={t("items:summary.criticalStock")}
          value={String(summary?.criticalStockCount ?? 0)}
          icon={OctagonAlert}
          tone={summary && summary.criticalStockCount > 0 ? "negative" : "neutral"}
        />
        <MetricCard
          label={t("items:summary.inventoryValue")}
          value={formatMoney(summary?.totalStockValue ?? 0)}
          icon={Wallet}
        />
      </div>

      <div className="flex flex-1 gap-6 overflow-hidden">
      <div className="flex w-80 shrink-0 flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-display text-neutral-900">{t("items:title")}</h1>
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("items:addItem")}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/items/bulk-import">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {t("items:bulkImport")}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/items/bulk-edit">
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {t("items:bulkEdit")}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/items/barcode">
              <Barcode className="h-4 w-4" aria-hidden="true" />
              {t("items:barcodeLabels")}
            </Link>
          </Button>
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
          <div className="flex-1 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-sm">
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
                    "flex w-full items-center justify-between border-b border-neutral-100 px-4 py-3 text-start transition-colors last:border-0 hover:bg-neutral-50",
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
            <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
              <div>
                <h2 className="text-headline text-neutral-900">{selectedItem.name}</h2>
                {selectedItem.sku && <p className="text-caption text-neutral-500">{selectedItem.sku}</p>}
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
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1 border-success-300 text-success-700 hover:bg-success-50"
                onClick={() => setAdjustDirection("in")}
              >
                <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
                {t("items:stockIn")}
              </Button>
              <Button
                variant="outline"
                className="flex-1 border-danger-300 text-danger-700 hover:bg-danger-50"
                onClick={() => setAdjustDirection("out")}
              >
                <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
                {t("items:stockOut")}
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => setTransferOpen(true)}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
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
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => createMutation.mutate(values))}>
          <Input label={t("items:form.name")} required {...register("name")} error={errors.name?.message} />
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
