import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { Button, Input, DataTable } from "@business-suite/ui";
import { toRupees } from "@business-suite/types";
import type { ItemWithStock, BulkItemUpdate } from "@business-suite/core";

interface RowEdits {
  salePrice: string;
  purchasePrice: string;
  stockAdjustment: string;
}

const EMPTY_EDITS: RowEdits = { salePrice: "", purchasePrice: "", stockAdjustment: "" };

export function BulkEditScreen() {
  const queryClient = useQueryClient();
  const [edits, setEdits] = React.useState<Record<string, RowEdits>>({});
  const [savedCount, setSavedCount] = React.useState<number | null>(null);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["items"],
    queryFn: () => window.api.listItems(),
  });

  const saveMutation = useMutation({
    mutationFn: (updates: BulkItemUpdate[]) => window.api.bulkUpdateItems(updates),
    onSuccess: (count) => {
      setSavedCount(count);
      setEdits({});
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });

  function setField(itemId: string, field: keyof RowEdits, value: string) {
    setSavedCount(null);
    setEdits((prev) => ({ ...prev, [itemId]: { ...(prev[itemId] ?? EMPTY_EDITS), [field]: value } }));
  }

  const updates: BulkItemUpdate[] = Object.entries(edits)
    .map(([itemId, row]) => {
      const update: BulkItemUpdate = { itemId };
      if (row.salePrice.trim() !== "") update.salePrice = Number(row.salePrice);
      if (row.purchasePrice.trim() !== "") update.purchasePrice = Number(row.purchasePrice);
      if (row.stockAdjustment.trim() !== "") update.stockAdjustment = Number(row.stockAdjustment);
      return update;
    })
    .filter((u) => u.salePrice != null || u.purchasePrice != null || u.stockAdjustment != null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-display text-neutral-900">Bulk Edit Items</h1>
        <Button
          disabled={updates.length === 0}
          isLoading={saveMutation.isPending}
          onClick={() => saveMutation.mutate(updates)}
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          Save Changes ({updates.length})
        </Button>
      </div>

      {savedCount != null && (
        <p className="text-body text-success-600">
          {savedCount} item{savedCount === 1 ? "" : "s"} updated.
        </p>
      )}

      {!isLoading && (
        <DataTable<ItemWithStock>
          rows={items}
          getRowId={(i) => i.id}
          columns={[
            { key: "name", header: "Item Name", render: (i) => i.name },
            { key: "stock", header: "Current Stock", align: "end", render: (i) => i.currentStock },
            {
              key: "salePrice",
              header: "Sale Price",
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
              header: "Purchase Price",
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
              header: "Stock Adjustment (+/-)",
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
          ]}
        />
      )}
    </div>
  );
}
