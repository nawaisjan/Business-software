import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Plus, Sparkles } from "lucide-react";
import { Button, Checkbox, Input, Modal, Select, cn } from "@business-suite/ui";
import type { BatchInput, UpdateItemInput } from "@business-suite/core/client";
import { formatMoney } from "@business-suite/types";
import { CreatableSelect } from "./CreatableSelect";
import { CameraScanButton } from "./CameraScanner";
import { ToggleGroup } from "./ToggleGroup";
import { ItemPacksField } from "./ItemPacksField";
import { ItemFormulaField } from "./ItemFormulaField";
import { BatchFields } from "./BatchFields";
import { HsCodeField } from "./FbrFields";
import { categoryPath, pickerOptions, useAddListEntry, useItemList } from "../lib/item-lists";
import { numberField } from "../lib/form-number";
import { resizeImageDataUrl } from "../lib/image";
import { taxTypeLabel } from "../lib/tax";
import { useErrorToast } from "../lib/use-error-toast";

/** Opens the file picker and returns the chosen photo resized as a data URL (null if cancelled). */
export async function pickItemPhoto(): Promise<string | null> {
  const result = await window.api.pickImage();
  return "cancelled" in result ? null : resizeImageDataUrl(result.dataUrl);
}

/** The picker's "use the shop's default" choice (stored as no tax type). */
const DEFAULT_TAX = "default";

/** Fields shared by Add item and Edit item; opening stock (and its batch) exists only when adding. */
export type ItemFormValues = UpdateItemInput & {
  openingStock?: number;
  openingBatch?: BatchInput | null;
};

/** A titled part of the form (Price, Stock), split from the one above by a hairline. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-neutral-100 pt-5">
      <h3 className="text-body font-semibold text-neutral-900">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The one item form, used by Add item and Edit item (plans/research/items-and-stock.md "Add / Edit
 * item form layout"): basics, then Price, then Stock on the left; photo, category and brand on
 * the right. Phones: one column in that order. The caller owns the form and what saving does.
 */
export function ItemFormModal({
  open,
  title,
  form,
  onSubmit,
  onSubmitAnother,
  isSaving,
  onClose,
  photo,
  withOpeningStock,
  itemId,
  savedCode,
}: {
  open: boolean;
  title: string;
  form: UseFormReturn<ItemFormValues>;
  onSubmit: (values: ItemFormValues) => void;
  /** "Save & add another" (Add item): saves and clears the form for the next item. */
  onSubmitAnother?: (values: ItemFormValues) => void;
  isSaving: boolean;
  onClose: () => void;
  /** The photo box at the top of the right column (Add item; Edit changes it on the item page). */
  photo?: React.ReactNode;
  withOpeningStock?: boolean;
  /** Editing: this item (its own code isn't "taken"). */
  itemId?: string;
  /** Editing: the code it has now (changing it warns about printed labels). */
  savedCode?: string | null;
}) {
  const { t } = useTranslation(["items", "common"]);
  const showError = useErrorToast();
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
  // Batch and expiry (plans/research/batches-and-expiry.md): only in shops that track them.
  const trackBatches = status?.business.trackBatches ?? false;
  // A medicine's formula (plans/research/shop-types.md, 1b): only in shops that track formulas.
  const trackFormula = status?.business.trackFormula ?? false;
  const hasBatch = trackBatches && (watch("hasBatch") ?? false);
  const openingStock = watch("openingStock");
  const needsOpeningBatch = !!withOpeningStock && hasBatch && typeof openingStock === "number" && openingStock > 0;
  React.useEffect(() => {
    if (!needsOpeningBatch) setValue("openingBatch", undefined);
  }, [needsOpeningBatch, setValue]);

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

  // The code: a live "already on …" check (the save checks again), and "Make code".
  const code = (watch("sku") ?? "").trim();
  const [taken, setTaken] = React.useState<{ code: string; name: string } | null>(null);
  React.useEffect(() => {
    if (!open || !code) return setTaken(null);
    const timer = setTimeout(() => {
      window.api
        .findItemByCode(code)
        .then((found) => setTaken(found && found.item.id !== itemId ? { code, name: found.item.name } : null))
        .catch(() => setTaken(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [code, open, itemId]);
  const [making, setMaking] = React.useState(false);
  const makeCode = () => {
    setMaking(true);
    window.api
      .nextItemCode()
      .then((next) => setValue("sku", next, { shouldDirty: true, shouldValidate: true }))
      .catch((e) => showError(e))
      .finally(() => setMaking(false));
  };
  const codeChanged = !!savedCode && code.toLowerCase() !== savedCode.trim().toLowerCase();

  // Live profit under the prices (Shopify: profit and margin next to the cost).
  const sale = watch("salePrice");
  const cost = watch("purchasePrice");
  const profit = typeof sale === "number" && typeof cost === "number" && sale > 0 && cost > 0 ? sale - cost : null;

  // Wholesale opens on its own when the item has it.
  const [wholesaleOpen, setWholesaleOpen] = React.useState(false);
  const hasWholesale = watch("wholesalePrice") != null || watch("minWholesaleQty") != null;

  const submit = handleSubmit(onSubmit);
  const submitAnother = onSubmitAnother && handleSubmit(onSubmitAnother);

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      className="max-w-4xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          {submitAnother && (
            <Button variant="outline" className="max-md:hidden" disabled={isSaving} onClick={submitAnother}>
              {t("items:form.saveAndAdd")}
            </Button>
          )}
          <Button isLoading={isSaving} onClick={submit}>
            {t("items:form.saveItem")}
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 content-start gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_15rem]"
        onSubmit={submit}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void submit();
          }
        }}
      >
        <div className="flex flex-col gap-4 md:col-start-1">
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
          <Input label={t("items:form.name")} required data-autofocus {...register("name")} error={errors.name?.message} />

          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="flex flex-col gap-1.5">
              {/* Buttons line up with the box (not its message); phones put them on the next line. */}
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1 max-md:basis-full">
                  <Input
                    label={t("items:form.code")}
                    placeholder={t("items:form.codePlaceholder")}
                    autoComplete="off"
                    // A scanner ends with Enter: that fills the box, it doesn't save the form.
                    onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                    {...register("sku")}
                    error={errors.sku?.message ?? (taken ? t("items:form.codeTaken", taken) : undefined)}
                  />
                </div>
                <div className="flex gap-2 md:mt-7">
                  <CameraScanButton onCode={(scanned) => setValue("sku", scanned, { shouldDirty: true, shouldValidate: true })} />
                  {!code && (
                    <Button variant="outline" onClick={makeCode} isLoading={making}>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      {t("items:form.makeCode")}
                    </Button>
                  )}
                </div>
              </div>
              {!taken && !errors.sku && (
                <p className={cn("text-caption", codeChanged ? "text-warning-700" : "text-neutral-500")}>
                  {codeChanged ? t("items:form.codeChangeWarning", { code: savedCode }) : t("items:form.codeHint")}
                </p>
              )}
            </div>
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
          {trackFormula && !isService && <ItemFormulaField form={form} />}
        </div>

        {/* Right column on wide screens; on phones it follows the basics. */}
        <aside className="flex flex-col gap-4 md:col-start-2 md:row-span-3 md:row-start-1 md:self-start">
          {photo}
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
        </aside>

        <div className="md:col-start-1">
          <Section title={t("items:form.priceSection")}>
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
            {profit != null && (
              <p
                className={cn("-mt-2 text-caption tabular-nums", profit < 0 ? "font-medium text-danger-600" : "text-success-700")}
              >
                {profit < 0
                  ? t("items:form.belowCost")
                  : t("items:form.profit", {
                      amount: formatMoney(Math.round(profit * 100)),
                      percent: Math.round((profit / sale!) * 100),
                    })}
              </p>
            )}
            {salesTax && defaultTaxType && (
              <Select
                label={t("items:form.taxType")}
                hint={t("items:form.taxTypeHint")}
                value={watch("taxTypeId") ?? DEFAULT_TAX}
                onValueChange={(value) => setValue("taxTypeId", value === DEFAULT_TAX ? null : value, { shouldDirty: true })}
                options={[
                  { value: DEFAULT_TAX, label: t("items:form.taxTypeDefault", { name: taxTypeLabel(t, defaultTaxType) }) },
                  ...taxTypes.map((tt) => ({ value: tt.id, label: taxTypeLabel(t, tt) })),
                ]}
              />
            )}
            {/* FBR needs it on every tax bill (plans/research/fbr-integration.md). */}
            {salesTax && (
              <HsCodeField
                value={watch("hsnCode") ?? ""}
                onChange={(value) => setValue("hsnCode", value, { shouldDirty: true, shouldValidate: !!errors.hsnCode })}
                error={errors.hsnCode?.message}
              />
            )}
            {wholesaleOpen || hasWholesale ? (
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
                  step="any"
                  {...register("minWholesaleQty", numberField)}
                  error={errors.minWholesaleQty?.message}
                />
              </div>
            ) : (
              <Button variant="ghost" size="sm" className="self-start" onClick={() => setWholesaleOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("items:form.addWholesale")}
              </Button>
            )}
          </Section>
        </div>

        {!isService && (
          <div className="md:col-start-1">
            <Section title={t("items:form.stockSection")}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {withOpeningStock && (
                  <Input
                    label={t("items:form.openingStock")}
                    type="number"
                    step="any"
                    {...register("openingStock", numberField)}
                    error={errors.openingStock?.message}
                  />
                )}
                <Input
                  label={t("items:form.minStockAlert")}
                  type="number"
                  step="any"
                  {...register("minStockAlert", numberField)}
                  error={errors.minStockAlert?.message}
                  hint={t("items:form.minStockAlertHint")}
                />
              </div>
              {trackBatches && (
                <Checkbox label={t("items:batch.hasBatch")} hint={t("items:batch.hasBatchHint")} {...register("hasBatch")} />
              )}
              {needsOpeningBatch && (
                <BatchFields
                  value={watch("openingBatch")}
                  onChange={(batch) =>
                    setValue("openingBatch", batch, { shouldDirty: true, shouldValidate: !!errors.openingBatch })
                  }
                  errors={{ batchNo: errors.openingBatch?.batchNo?.message, expiresOn: errors.openingBatch?.expiresOn?.message }}
                />
              )}
              {unitId && <ItemPacksField form={form} units={units} baseUnitId={unitId} onCreateUnit={addUnit} />}
            </Section>
          </div>
        )}
      </form>
    </Modal>
  );
}
