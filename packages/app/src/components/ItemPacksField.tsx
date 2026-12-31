import { useFieldArray, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import type { Unit } from "@business-suite/db";
import { CreatableSelect } from "./CreatableSelect";
import type { ItemFormValues } from "./ItemFormModal";
import { numberField } from "../lib/form-number";
import { pickerOptions } from "../lib/item-lists";

/**
 * The packs an item comes in (plans/research/items-and-stock.md): "Carton = 12 Piece", each
 * with its own barcode if it has one. Bills can then be entered in packs; stock stays in pieces.
 */
export function ItemPacksField({
  form,
  units,
  baseUnitId,
  onCreateUnit,
}: {
  form: UseFormReturn<ItemFormValues>;
  units: Unit[];
  baseUnitId: string;
  onCreateUnit: (name: string) => Promise<{ id: string }>;
}) {
  const { t } = useTranslation("items");
  const { register, watch, setValue, control, formState } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "packs" });
  const baseName = units.find((u) => u.id === baseUnitId)?.name ?? "";
  const errors = formState.errors.packs;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-body font-medium text-neutral-900">{t("packs.title")}</legend>
      <p className="text-caption text-neutral-500">{t("packs.hint", { unit: baseName })}</p>
      {fields.map((field, i) => {
        const unitId = watch(`packs.${i}.unitId`);
        return (
          <div key={field.id} className="grid grid-cols-[1fr_7rem_1fr_auto] items-start gap-2">
            <CreatableSelect
              label={t("packs.unit")}
              value={unitId || undefined}
              onValueChange={(value) => setValue(`packs.${i}.unitId`, value, { shouldValidate: formState.isSubmitted })}
              options={pickerOptions(
                units.filter((u) => u.id !== baseUnitId),
                unitId,
              )}
              onCreate={onCreateUnit}
              addNewLabel={t("form.addNewUnit")}
              promptLabel={t("form.unit")}
            />
            <Input
              label={t("packs.factor", { unit: baseName })}
              type="number"
              min={1}
              step="any"
              {...register(`packs.${i}.factor`, numberField)}
              error={errors?.[i]?.factor?.message ?? errors?.[i]?.unitId?.message}
            />
            <Input label={t("packs.barcode")} {...register(`packs.${i}.barcode`)} error={errors?.[i]?.barcode?.message} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-7"
              aria-label={t("packs.remove")}
              title={t("packs.remove")}
              onClick={() => remove(i)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        );
      })}
      {fields.length < 10 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => append({ unitId: "", factor: 12 })}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("packs.add")}
        </Button>
      )}
    </fieldset>
  );
}
