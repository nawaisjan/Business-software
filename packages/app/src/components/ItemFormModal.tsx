import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal, Select } from "@business-suite/ui";
import type { UpdateItemInput } from "@business-suite/core/client";
import { CreatableSelect } from "./CreatableSelect";
import { CameraScanButton } from "./CameraScanner";
import { ToggleGroup } from "./ToggleGroup";
import { ItemPacksField } from "./ItemPacksField";
import { categoryPath, pickerOptions, useAddListEntry, useItemList } from "../lib/item-lists";
import { numberField } from "../lib/form-number";
import { resizeImageDataUrl } from "../lib/image";
import { taxTypeLabel } from "../lib/tax";

/** Opens the file picker and returns the chosen photo resized as a data URL (null if cancelled). */
export async function pickItemPhoto(): Promise<string | null> {
  const result = await window.api.pickImage();
  return "cancelled" in result ? null : resizeImageDataUrl(result.dataUrl);
}

/** The picker's "use the shop's default" choice (stored as no tax type). */
const DEFAULT_TAX = "default";

/** Fields shared by Add item and Edit item; opening stock exists only when adding. */
export type ItemFormValues = UpdateItemInput & {
  openingStock?: number;
  sku?: string;
};

/**
 * The one item form, used by Add item (Items list) and Edit item (item detail). The caller
 * owns the form (its schema and values) and what saving does.
 */
export function ItemFormModal({
  open,
  title,
  form,
  onSubmit,
  isSaving,
  onClose,
  photo,
  withOpeningStock,
  withCode,
}: {
  open: boolean;
  title: string;
  form: UseFormReturn<ItemFormValues>;
  onSubmit: (values: ItemFormValues) => void;
  isSaving: boolean;
  onClose: () => void;
  /** Photo picker shown under the name (Add item only). */
  photo?: React.ReactNode;
  withOpeningStock?: boolean;
  /** Shows the barcode/code field (Add item: the till fills in a scanned code). */
  withCode?: boolean;
}) {
  const { t } = useTranslation(["items", "common"]);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const { data: categories = [] } = useItemList("categories", open);
  const { data: brands = [] } = useItemList("brands", open);
  const { data: units = [] } = useItemList("units", open);
  const addCategory = useAddListEntry("categories");
  const addBrand = useAddListEntry("brands");
  const addUnit = useAddListEntry("units");

  // Sales tax shows only in shops that charge it (plans/research/sales-tax.md).
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
    enabled: open,
  });
  const salesTax = status?.business.salesTaxEnabled ?? false;
  const { data: taxTypes = [] } = useQuery({
    queryKey: ["tax-types"],
    queryFn: () => window.api.listTaxTypes(),
    enabled: open && salesTax,
  });
  const defaultTaxType = taxTypes.find((tt) => tt.isDefault);

  const unitId = watch("unitId");
  // A service (repair, stitching, delivery) has no stock: no packs, opening stock or low-stock alert.
  const isService = watch("isService") ?? false;
  const setKind = (kind: "product" | "service") => {
    setValue("isService", kind === "service", { shouldDirty: true });
    if (kind === "service") {
      setValue("openingStock", 0);
      setValue("minStockAlert", undefined);
      setValue("packs", []);
    }
  };
  const submit = handleSubmit(onSubmit);
  const minStockAlertInput = (
    <Input
      label={t("items:form.minStockAlert")}
      type="number"
      {...register("minStockAlert", numberField)}
      error={errors.minStockAlert?.message}
      hint={t("items:form.minStockAlertHint")}
    />
  );

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={isSaving} onClick={submit}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-1">
          <ToggleGroup
            label={t("items:form.kind")}
            value={isService ? "service" : "product"}
            onChange={setKind}
            options={[
              { value: "product", label: t("items:form.product") },
              { value: "service", label: t("items:form.service") },
            ]}
          />
          {isService && <p className="text-caption text-neutral-500">{t("items:form.serviceHint")}</p>}
        </div>
        <Input label={t("items:form.name")} required {...register("name")} error={errors.name?.message} />

        {withCode && (
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input label={t("items:columns.sku")} {...register("sku")} error={errors.sku?.message} />
            </div>
            <CameraScanButton onCode={(code) => setValue("sku", code, { shouldDirty: true, shouldValidate: true })} />
          </div>
        )}

        {photo}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <CreatableSelect
            label={t("items:form.category")}
            value={watch("categoryId")}
            onValueChange={(value) => setValue("categoryId", value)}
            options={pickerOptions(categories, watch("categoryId"), (c) => categoryPath(c, categories))}
            onCreate={addCategory}
            addNewLabel={t("items:form.addNewCategory")}
            promptLabel={t("items:form.category")}
          />
          <CreatableSelect
            label={t("items:form.brand")}
            value={watch("brandId") ?? undefined}
            onValueChange={(value) => setValue("brandId", value)}
            options={pickerOptions(brands, watch("brandId"))}
            onCreate={addBrand}
            addNewLabel={t("items:form.addNewBrand")}
            promptLabel={t("items:form.brand")}
          />
          <CreatableSelect
            label={t("items:form.unit")}
            value={unitId}
            onValueChange={(value) => setValue("unitId", value)}
            options={pickerOptions(units, unitId)}
            onCreate={addUnit}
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
            {...register("salePrice", numberField)}
            error={errors.salePrice?.message}
          />
          <Input
            label={t("items:form.purchasePrice")}
            type="number"
            step="0.01"
            {...register("purchasePrice", numberField)}
            error={errors.purchasePrice?.message}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t("items:form.wholesalePrice")}
            type="number"
            step="0.01"
            {...register("wholesalePrice", numberField)}
            error={errors.wholesalePrice?.message}
          />
          <Input
            label={t("items:form.minWholesaleQty")}
            type="number"
            {...register("minWholesaleQty", numberField)}
            error={errors.minWholesaleQty?.message}
          />
        </div>

        {unitId && !isService && <ItemPacksField form={form} units={units} baseUnitId={unitId} onCreateUnit={addUnit} />}

        {salesTax && defaultTaxType && (
          <Select
            label={t("items:form.taxType")}
            hint={t("items:form.taxTypeHint")}
            value={watch("taxTypeId") ?? DEFAULT_TAX}
            onValueChange={(value) =>
              setValue("taxTypeId", value === DEFAULT_TAX ? null : value, {
                shouldDirty: true,
              })
            }
            options={[
              {
                value: DEFAULT_TAX,
                label: t("items:form.taxTypeDefault", {
                  name: taxTypeLabel(t, defaultTaxType),
                }),
              },
              ...taxTypes.map((tt) => ({
                value: tt.id,
                label: taxTypeLabel(t, tt),
              })),
            ]}
          />
        )}

        {isService ? null : withOpeningStock ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t("items:form.openingStock")}
              type="number"
              {...register("openingStock", numberField)}
              error={errors.openingStock?.message}
            />
            {minStockAlertInput}
          </div>
        ) : (
          minStockAlertInput
        )}
      </form>
    </Modal>
  );
}
