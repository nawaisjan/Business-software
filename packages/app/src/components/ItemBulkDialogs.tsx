import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, ConfirmDialog, Modal, Select, useToast } from "@business-suite/ui";
import type { ItemWithStock } from "@business-suite/core";
import { categoryPath, pickerOptions, useItemList } from "../lib/item-lists";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useUndoAction } from "../lib/use-undo-action";

const NONE = " none";

/**
 * Items → select → Delete (plans/research/items-and-stock.md). Items that still have stock stay:
 * the dialog says so before anything happens, and the toast says which were kept.
 */
export function DeleteItemsDialog({
  items,
  onClose,
  onDone,
}: {
  /** The items to delete; empty = closed. */
  items: ItemWithStock[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation("items");
  const queryClient = useQueryClient();
  const toast = useToast();
  const undo = useUndoAction();
  const withStock = items.filter((i) => !i.isService && i.currentStock !== 0).length;
  const deletable = items.length - withStock;

  const mutation = useMutation({
    mutationFn: () => window.api.deleteItems(items.map((i) => i.id)),
    onSuccess: (result) => {
      invalidateBusinessData(queryClient);
      const ids = result.deleted.map((d) => d.id);
      if (ids.length > 0)
        toast.success(t("delete.done", { count: ids.length }), {
          description: result.withStock.length > 0 ? t("delete.kept", { count: result.withStock.length }) : undefined,
          action: undo(() => window.api.restoreItems(ids), t("delete.restored", { count: ids.length })),
        });
      else toast.error(t("delete.noneDeleted", { count: result.withStock.length }));
      onDone();
    },
  });

  return (
    <ConfirmDialog
      open={items.length > 0}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          mutation.reset();
        }
      }}
      tone={deletable === 0 ? "default" : "danger"}
      title={items.length === 1 ? t("delete.titleOne", { name: items[0]!.name }) : t("delete.titleMany", { count: items.length })}
      description={
        <span className="flex flex-col gap-2">
          {deletable > 0 && <span>{t("delete.description")}</span>}
          {withStock > 0 && (
            <span className="text-warning-700">
              {deletable === 0 ? t("delete.allHaveStock", { count: withStock }) : t("delete.someHaveStock", { count: withStock })}
            </span>
          )}
        </span>
      }
      confirmLabel={
        deletable === 0
          ? t("delete.gotIt")
          : deletable === items.length
            ? t("delete.confirm")
            : t("delete.confirmSome", { count: deletable })
      }
      onConfirm={() => {
        if (deletable === 0) onClose();
        else mutation.mutate();
      }}
      isLoading={mutation.isPending}
      error={mutation.error ? ipcErrorMessage(mutation.error) : null}
    />
  );
}

/** Items → select → Set category: one category (or none) for every ticked item. */
export function SetCategoryModal({ itemIds, onClose, onDone }: { itemIds: string[]; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: categories = [] } = useItemList("categories");
  const [categoryId, setCategoryId] = React.useState("");
  const open = itemIds.length > 0;
  React.useEffect(() => {
    if (open) setCategoryId("");
  }, [open]);

  const mutation = useMutation({
    mutationFn: () => window.api.setItemsCategory({ itemIds, categoryId: categoryId === NONE ? null : categoryId }),
    onSuccess: (count) => {
      invalidateBusinessData(queryClient);
      toast.success(t("items:setCategory.done", { count }));
      onDone();
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          mutation.reset();
        }
      }}
      title={t("items:setCategory.title", { count: itemIds.length })}
      description={t("items:setCategory.description")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={!categoryId} isLoading={mutation.isPending}>
            {t("items:setCategory.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Select
          label={t("items:form.category")}
          placeholder={t("items:setCategory.placeholder")}
          value={categoryId}
          onValueChange={setCategoryId}
          options={[
            ...pickerOptions(categories, null, (c) => categoryPath(c, categories)),
            { value: NONE, label: t("items:filters.noCategory") },
          ]}
        />
        {mutation.error && <p className="text-caption text-danger-600">{ipcErrorMessage(mutation.error)}</p>}
      </div>
    </Modal>
  );
}
