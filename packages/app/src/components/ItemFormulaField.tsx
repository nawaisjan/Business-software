import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useFieldArray, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import type { ItemFormValues } from "./ItemFormModal";

/** Most salts in one formula (core's compositionSchema checks the same). */
const MAX_SALTS = 6;

/**
 * A medicine's formula on the item form (plans/research/shop-types.md, 1b): one row per salt with its
 * strength. Salt names the shop already uses are suggested, so "Paracetamol" is typed one way.
 */
export function ItemFormulaField({ form }: { form: UseFormReturn<ItemFormValues> }) {
  const { t } = useTranslation("items");
  const { register, control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "composition" });
  const { data: salts = [] } = useQuery({ queryKey: ["salts"], queryFn: () => window.api.listSalts() });
  const listId = React.useId();

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-body font-medium text-neutral-900">{t("formula.title")}</legend>
      <p className="text-caption text-neutral-500">{t("formula.hint")}</p>
      <datalist id={listId}>
        {salts.map((s) => (
          <option key={s.name} value={s.name} />
        ))}
      </datalist>
      {fields.map((field, i) => (
        <div key={field.id} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-start gap-2">
          <Input
            label={t("formula.salt")}
            placeholder={t("formula.saltPlaceholder")}
            list={listId}
            autoComplete="off"
            {...register(`composition.${i}.salt`)}
          />
          <Input
            label={t("formula.strength")}
            placeholder={t("formula.strengthPlaceholder")}
            {...register(`composition.${i}.strength`)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-7"
            aria-label={t("formula.remove")}
            title={t("formula.remove")}
            onClick={() => remove(i)}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
      {fields.length < MAX_SALTS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => append({ salt: "", strength: "" })}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {fields.length ? t("formula.addSalt") : t("formula.add")}
        </Button>
      )}
    </fieldset>
  );
}
