import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ImagePlus } from "lucide-react";
import { Button, useToast } from "@business-suite/ui";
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
  // Save & add another: a new round is a fresh form (empty boxes, cursor in the name).
  const [round, setRound] = React.useState(0);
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
    mutationFn: async ({ input }: { input: CreateItemInput; another: boolean }) => {
      const item = await window.api.createItem(input);
      if (pendingImage) await window.api.setItemImage(item.id, dataUrlToBase64(pendingImage));
      return item;
    },
    onSuccess: (item, { another }) => {
      // Opening stock moves stock value, so refresh everything that shows it.
      invalidateBusinessData(queryClient);
      toast.success(t("items:feedback.itemAdded", { name: item.name }));
      // Save & add another: an empty form for the next item, keeping its category, brand and unit.
      if (another) {
        const { categoryId, brandId, unitId } = form.getValues();
        form.reset({ openingStock: 0, categoryId, brandId, unitId });
        setPendingImage(null);
        setRound((r) => r + 1);
        return;
      }
      handleClose();
      if (onCreated) onCreated(item);
      else navigate(`/items/${item.id}`);
    },
    onError: (e) => showError(e),
  });
  const save = (values: ItemFormValues, another: boolean) =>
    createMutation.mutate({ input: { ...values, openingStock: values.openingStock ?? 0 }, another });

  return (
    <ItemFormModal
      key={round}
      open={open}
      title={t("items:addItem")}
      form={form}
      onSubmit={(values) => save(values, false)}
      // The till adds the new item to the bill: one at a time there.
      onSubmitAnother={onCreated ? undefined : (values) => save(values, true)}
      isSaving={createMutation.isPending}
      onClose={handleClose}
      withOpeningStock
      photo={
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void pickItemPhoto().then((photo) => photo && setPendingImage(photo))}
            aria-label={pendingImage ? t("items:form.changePhoto") : t("items:form.addPhoto")}
            className="flex aspect-square w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-neutral-300 bg-neutral-50 text-caption text-neutral-500 transition-colors hover:border-accent-400 hover:text-accent-600 max-md:aspect-[3/1]"
          >
            {pendingImage ? (
              <img src={pendingImage} alt="" className="h-full w-full object-cover" />
            ) : (
              <>
                <ImagePlus className="h-7 w-7" aria-hidden="true" />
                {t("items:form.addPhoto")}
              </>
            )}
          </button>
          {pendingImage && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setPendingImage(null)}>
              {t("items:form.removePhoto")}
            </Button>
          )}
        </div>
      }
    />
  );
}
