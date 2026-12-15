import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { SuggestInput, cn, useToast, type Suggestion } from "@business-suite/ui";
import type { ItemUnitResult } from "@business-suite/core";
import { COMMON_UNITS } from "@business-suite/core/client";
import { pickerOptions, useAddListEntry, useItemList } from "../lib/item-lists";
import { useErrorToast } from "../lib/use-error-toast";

/** The "+ Add new unit" row's value; every other row's value is the unit's name. */
const ADD = "";
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * The Unit of a bill line: search the shop's units and the common ones, or add a new one. The pick
 * is saved on the item (plans/research/sale-screen.md). Its stock and price keep their numbers.
 */
export function LineUnitPicker({
  line: { itemId, name: itemName, unitId = null, unitName },
  onPicked,
  className,
}: {
  line: { itemId: string; name: string; unitId?: string | null; unitName: string | null };
  onPicked: (unit: ItemUnitResult) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const { data: units } = useItemList("units");
  const addUnit = useAddListEntry("units");
  const [text, setText] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  const save = useMutation({
    mutationFn: async (name: string) => {
      const unit = units!.find((u) => u.archivedAt == null && sameName(u.name, name)) ?? (await addUnit(name));
      return window.api.setItemUnit({ itemId, unitId: unit.id, currentUnitId: unitId });
    },
    onSuccess: (unit) => {
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      // Changed elsewhere first: say why the unit isn't the one just picked.
      if (!unit.changed) toast.info(t("unitPicker.alreadySet", { name: unit.itemName, unit: unit.unitName }));
      setText("");
      onPicked(unit);
    },
    onError: (e) => showError(e),
  });

  const typed = text.trim();
  const own = pickerOptions(units ?? []).map((u) => u.label);
  // A common unit the shop has (or has archived) isn't offered a second time.
  const common = COMMON_UNITS.filter((name) => !units?.some((u) => sameName(u.name, name)));
  const names = [...own, ...common];
  const matches: Suggestion[] = names
    .filter((name) => name.toLocaleLowerCase().includes(typed.toLocaleLowerCase()))
    .map((name) => ({ value: name, label: name }));
  const add: Suggestion = {
    value: ADD,
    label: typed ? t("unitPicker.addNamed", { name: typed }) : t("unitPicker.addNew"),
    isAction: true,
  };
  const suggestions = !units
    ? []
    : typed
      ? names.some((n) => sameName(n, typed))
        ? matches
        : [...matches, add]
      : [add, ...matches];

  return (
    <SuggestInput
      openOnFocus
      value={text}
      onValueChange={setText}
      suggestions={suggestions}
      onPick={(s) => {
        if (s.value !== ADD) save.mutate(s.value);
        else if (typed) save.mutate(typed);
        else setAdding(true);
      }}
      onBlur={() => {
        setAdding(false);
        if (!save.isPending) setText("");
      }}
      maxLength={60}
      readOnly={save.isPending}
      placeholder={adding ? t("unitPicker.typeName") : (unitName ?? t("unitPicker.choose"))}
      aria-label={
        unitName ? t("unitPicker.changeFor", { name: itemName, unit: unitName }) : t("unitPicker.chooseFor", { name: itemName })
      }
      trailing={<ChevronDown className="pointer-events-none me-1 h-4 w-4 text-neutral-400" aria-hidden="true" />}
      className={cn(unitName && !adding && "placeholder:text-neutral-800", className)}
    />
  );
}
