import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { Package, Save } from "lucide-react";
import { Button, Input, DataTable, EmptyState, SkeletonRows, cn } from "@business-suite/ui";
import { toRupees } from "@business-suite/types";
import type { ItemWithStock, BulkItemUpdate } from "@business-suite/core";
import { hsCodeSchema } from "@business-suite/core/client";
import { useErrorToast } from "../lib/use-error-toast";
import { invalidateBusinessData } from "../lib/invalidate";
import { QueryView } from "../components/QueryStates";
import { PageHeader } from "../components/PageHeader";

interface RowEdits {
  salePrice: string;
  purchasePrice: string;
  stockAdjustment: string;
  hsnCode: string;
}

const EMPTY_EDITS: RowEdits = {
  salePrice: "",
  purchasePrice: "",
  stockAdjustment: "",
  hsnCode: "",
};

/** A typed HS code in FBR's form (3401.1100), or why not; blank = unchanged. */
function hsCodeEdit(typed: string): { code?: string; error?: string } {
  if (!typed.trim()) return {};
  const parsed = hsCodeSchema.safeParse(typed);
  return parsed.success ? { code: parsed.data ?? "" } : { error: parsed.error.issues[0]?.message };
}

export function BulkEditScreen() {
  const { t } = useTranslation(["bulkEdit", "common"]);
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const navigate = useNavigate();
  // Opened from Items with rows ticked: only those items (Items → select → Bulk edit).
  const picked = (useLocation().state as { itemIds?: string[] } | null)?.itemIds;
  const [edits, setEdits] = React.useState<Record<string, RowEdits>>({});
  const [savedCount, setSavedCount] = React.useState<number | null>(null);

  const itemsQuery = useQuery({
    queryKey: ["items"],
    queryFn: () => window.api.listItems(),
  });
  // FBR needs an HS code on every tax bill: fill many at once here.
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const salesTax = status?.business.salesTaxEnabled ?? false;

  const saveMutation = useMutation({
    mutationFn: (updates: BulkItemUpdate[]) => window.api.bulkUpdateItems(updates),
    onSuccess: (count) => {
      setSavedCount(count);
      setEdits({});
      // Prices and stock both change, so refresh every value that depends on them.
      invalidateBusinessData(queryClient);
    },
    onError: (e) => showError(e),
  });

  function setField(itemId: string, field: keyof RowEdits, value: string) {
    setSavedCount(null);
    setEdits((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] ?? EMPTY_EDITS), [field]: value },
    }));
  }

  const updates: BulkItemUpdate[] = Object.entries(edits)
    .map(([itemId, row]) => {
      const update: BulkItemUpdate = { itemId };
      if (row.salePrice.trim() !== "") update.salePrice = Number(row.salePrice);
      if (row.purchasePrice.trim() !== "") update.purchasePrice = Number(row.purchasePrice);
      if (row.stockAdjustment.trim() !== "") update.stockAdjustment = Number(row.stockAdjustment);
      const hs = hsCodeEdit(row.hsnCode);
      if (hs.code) update.hsnCode = hs.code;
      return update;
    })
    .filter((u) => u.salePrice != null || u.purchasePrice != null || u.stockAdjustment != null || u.hsnCode != null);
  const badHsCode = Object.values(edits).some((row) => hsCodeEdit(row.hsnCode).error);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("bulkEdit:title")}
        back={{ to: "/items", label: t("items:detail.back") }}
        actions={
          <Button
            size="sm"
            disabled={updates.length === 0 || badHsCode}
            isLoading={saveMutation.isPending}
            onClick={() => saveMutation.mutate(updates)}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {t("bulkEdit:saveChanges", { count: updates.length })}
          </Button>
        }
      />

      {picked && (
        <p className="-mt-3 text-body text-neutral-600">
          {t("bulkEdit:editingSelected", { count: picked.length })}{" "}
          <button
            type="button"
            className="font-medium text-accent-700 hover:underline"
            onClick={() => navigate("/items/bulk-edit", { replace: true })}
          >
            {t("bulkEdit:showAll")}
          </button>
        </p>
      )}
      {savedCount != null && <p className="text-body text-success-600">{t("bulkEdit:updatedCount", { count: savedCount })}</p>}
      {badHsCode && (
        <p role="alert" className="text-body text-danger-600">
          {t("bulkEdit:badHsCode")}
        </p>
      )}

      <QueryView query={itemsQuery} loading={<SkeletonRows rows={8} columns={5} />}>
        {(all) => {
          const items = picked ? all.filter((i) => picked.includes(i.id)) : all;
          return items.length === 0 ? (
            <EmptyState
              icon={Package}
              title={t("bulkEdit:emptyTitle")}
              description={t("bulkEdit:emptyDescription")}
              action={<Button onClick={() => navigate("/items?new=1")}>{t("bulkEdit:addItem")}</Button>}
              secondaryAction={
                <Button variant="outline" onClick={() => navigate("/items/bulk-import")}>
                  {t("bulkEdit:importFromExcel")}
                </Button>
              }
            />
          ) : (
            <DataTable<ItemWithStock>
              rows={items}
              getRowId={(i) => i.id}
              columns={[
                {
                  key: "name",
                  header: t("bulkEdit:columns.itemName"),
                  render: (i) => i.name,
                },
                {
                  key: "stock",
                  header: t("bulkEdit:columns.currentStock"),
                  align: "end",
                  render: (i) => i.currentStock,
                },
                {
                  key: "salePrice",
                  header: t("bulkEdit:columns.salePrice"),
                  align: "end",
                  render: (i) => (
                    <Input
                      className="h-8 w-24"
                      type="number"
                      step="0.01"
                      placeholder={String(toRupees(i.salePrice))}
                      value={edits[i.id]?.salePrice ?? ""}
                      onChange={(e) => setField(i.id, "salePrice", e.target.value)}
                    />
                  ),
                },
                {
                  key: "purchasePrice",
                  header: t("bulkEdit:columns.purchasePrice"),
                  align: "end",
                  render: (i) => (
                    <Input
                      className="h-8 w-24"
                      type="number"
                      step="0.01"
                      placeholder={String(toRupees(i.purchasePrice ?? 0))}
                      value={edits[i.id]?.purchasePrice ?? ""}
                      onChange={(e) => setField(i.id, "purchasePrice", e.target.value)}
                    />
                  ),
                },
                {
                  key: "stockAdjustment",
                  header: t("bulkEdit:columns.stockAdjustment"),
                  align: "end",
                  render: (i) => (
                    <Input
                      className="h-8 w-24"
                      type="number"
                      placeholder="0"
                      value={edits[i.id]?.stockAdjustment ?? ""}
                      onChange={(e) => setField(i.id, "stockAdjustment", e.target.value)}
                    />
                  ),
                },
                ...(salesTax
                  ? [
                      {
                        key: "hsnCode",
                        header: t("bulkEdit:columns.hsCode"),
                        render: (i: ItemWithStock) => {
                          const typed = edits[i.id]?.hsnCode ?? "";
                          const { error } = hsCodeEdit(typed);
                          return (
                            <Input
                              className={cn("h-8 w-28 font-mono", error && "border-danger-500 focus-visible:ring-danger-500")}
                              aria-label={t("bulkEdit:columns.hsCodeFor", { name: i.name })}
                              placeholder={i.hsnCode ?? "3401.1100"}
                              title={error}
                              aria-invalid={!!error || undefined}
                              value={typed}
                              onChange={(e) => setField(i.id, "hsnCode", e.target.value)}
                            />
                          );
                        },
                      },
                    ]
                  : []),
              ]}
            />
          );
        }}
      </QueryView>
    </div>
  );
}
