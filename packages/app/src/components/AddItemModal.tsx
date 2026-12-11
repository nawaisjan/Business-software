import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ImagePlus } from "lucide-react";
import { useToast } from "@business-suite/ui";
import { createItemSchema, type CreateItemInput } from "@business-suite/core/client";
import type { Item } from "@business-suite/db";
import { dataUrlToBase64 } from "../lib/image";
import { useErrorToast } from "../lib/use-error-toast";
import { invalidateBusinessData } from "../lib/invalidate";
import { ItemFormModal, pickItemPhoto, type ItemFormValues } from "./ItemFormModal";

/**
 * Add item: the shared item form plus a photo and opening stock. When saved it opens the new
 * item, unless the caller takes it (the till adds it to the bill instead).
 */
export function AddItemModal({
  open,
  onClose,
  defaults,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** Values to fill in: a scanned code the shop doesn't have yet, or a searched name. */
  defaults?: { name?: string; sku?: string };
  onCreated?: (item: Item) => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [pendingImage, setPendingImage] = React.useState<string | null>(null);
  const form = useForm<ItemFormValues>({
    resolver: zodResolver(createItemSchema),
    defaultValues: { openingStock: 0 },
  });
  React.useEffect(() => {
    if (open) form.reset({ openingStock: 0, ...defaults });
  }, [open, defaults, form]);

  function handleClose() {
    form.reset({ openingStock: 0 });
    setPendingImage(null);
    onClose();
  }

  const createMutation = useMutation({
    mutationFn: async (input: CreateItemInput) => {
      const item = await window.api.createItem(input);
      if (pendingImage) await window.api.setItemImage(item.id, dataUrlToBase64(pendingImage));
      return item;
    },
    onSuccess: (item) => {
      // Opening stock moves stock value, so refresh everything that shows it.
      invalidateBusinessData(queryClient);
      handleClose();
      toast.success(t("items:feedback.itemAdded", { name: item.name }));
      if (onCreated) onCreated(item);
      else navigate(`/items/${item.id}`);
    },
    onError: (e) => showError(e),
  });

  return (
    <ItemFormModal
      open={open}
      title={t("items:addItem")}
      form={form}
      onSubmit={(values) =>
        createMutation.mutate({
          ...values,
          openingStock: values.openingStock ?? 0,
        })
      }
      isSaving={createMutation.isPending}
      onClose={handleClose}
      withOpeningStock
      withCode
      photo={
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void pickItemPhoto().then((photo) => photo && setPendingImage(photo))}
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
      }
    />
  );
}
