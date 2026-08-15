import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Package, Plus, Search, Barcode, FileSpreadsheet, Pencil } from "lucide-react";
import { Button, Input, Modal, EmptyState, DataTable } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { createItemSchema, type CreateItemInput } from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";

const LOW_STOCK_THRESHOLD = 5;

export function ItemsScreen() {
  const { t } = useTranslation(["items", "common"]);
  const [search, setSearch] = React.useState("");
  const [modalOpen, setModalOpen] = React.useState(false);
  const queryClient = useQueryClient();

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["items", search],
    queryFn: () => window.api.listItems(search || undefined),
  });

  const createMutation = useMutation({
    mutationFn: (input: CreateItemInput) => window.api.createItem(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      setModalOpen(false);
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
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-display text-neutral-900">{t("items:title")}</h1>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/items/bulk-import">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {t("items:bulkImport")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/items/bulk-edit">
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {t("items:bulkEdit")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/items/barcode">
              <Barcode className="h-4 w-4" aria-hidden="true" />
              {t("items:barcodeLabels")}
            </Link>
          </Button>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("items:addItem")}
          </Button>
        </div>
      </div>

      <div className="max-w-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <Input
            placeholder={t("items:searchPlaceholder")}
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {!isLoading && items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={t("items:emptyTitle")}
          description={t("items:emptyDescription")}
          action={<Button onClick={() => setModalOpen(true)}>{t("items:addItem")}</Button>}
        />
      ) : (
        <DataTable<ItemWithStock>
          rows={items}
          getRowId={(i) => i.id}
          columns={[
            { key: "name", header: t("items:columns.name"), render: (i) => i.name },
            {
              key: "stock",
              header: t("items:columns.stock"),
              align: "end",
              render: (i) => (
                <span className={i.currentStock <= LOW_STOCK_THRESHOLD ? "text-danger-600" : "text-neutral-900"}>
                  {i.currentStock}
                </span>
              ),
            },
            {
              key: "salePrice",
              header: t("items:columns.salePrice"),
              align: "end",
              render: (i) => formatMoney(i.salePrice),
            },
          ]}
        />
      )}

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
    </div>
  );
}
