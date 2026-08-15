import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router-dom";
import { Package, Plus, Search, Barcode, FileSpreadsheet, Pencil } from "lucide-react";
import { Button, Input, Modal, EmptyState, DataTable } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { createItemSchema, type CreateItemInput } from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";

const LOW_STOCK_THRESHOLD = 5;

export function ItemsScreen() {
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
        <h1 className="text-display text-neutral-900">Items</h1>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/items/bulk-import">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Bulk Import
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/items/bulk-edit">
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Bulk Edit
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/items/barcode">
              <Barcode className="h-4 w-4" aria-hidden="true" />
              Barcode Labels
            </Link>
          </Button>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Item
          </Button>
        </div>
      </div>

      <div className="max-w-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <Input
            placeholder="Search items"
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {!isLoading && items.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No items yet"
          description="Add your first product to start tracking stock and pricing."
          action={<Button onClick={() => setModalOpen(true)}>Add Item</Button>}
        />
      ) : (
        <DataTable<ItemWithStock>
          rows={items}
          getRowId={(i) => i.id}
          columns={[
            { key: "name", header: "Item Name", render: (i) => i.name },
            {
              key: "stock",
              header: "Current Stock",
              align: "end",
              render: (i) => (
                <span className={i.currentStock <= LOW_STOCK_THRESHOLD ? "text-danger-600" : "text-neutral-900"}>
                  {i.currentStock}
                </span>
              ),
            },
            {
              key: "salePrice",
              header: "Sale Price",
              align: "end",
              render: (i) => formatMoney(i.salePrice),
            },
          ]}
        />
      )}

      <Modal
        open={modalOpen}
        onOpenChange={onOpenChange}
        title="Add Item"
        footer={
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmit((values) => createMutation.mutate(values))}
              isLoading={createMutation.isPending}
            >
              Save
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => createMutation.mutate(values))}>
          <Input label="Item Name" required {...register("name")} error={errors.name?.message} />
          <Input
            label="Sale Price"
            type="number"
            step="0.01"
            required
            {...register("salePrice", { valueAsNumber: true })}
            error={errors.salePrice?.message}
          />
          <Input
            label="Purchase Price"
            type="number"
            step="0.01"
            {...register("purchasePrice", { valueAsNumber: true })}
            error={errors.purchasePrice?.message}
          />
          <Input
            label="Opening Stock"
            type="number"
            {...register("openingStock", { valueAsNumber: true })}
            error={errors.openingStock?.message}
          />
        </form>
      </Modal>
    </div>
  );
}
