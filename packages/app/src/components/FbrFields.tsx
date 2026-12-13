import * as React from "react";
import { useTranslation } from "react-i18next";
import { SuggestInput, type Suggestion } from "@business-suite/ui";
import type { FbrOption } from "@business-suite/core";
import { useFbrList } from "../lib/fbr";

const MAX_SUGGESTIONS = 8;

/** Up to 8 entries matching every word typed (any case). */
function matching(options: FbrOption[], typed: string, toSuggestion: (o: FbrOption) => Suggestion): Suggestion[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found: Suggestion[] = [];
  for (const o of options) {
    const text = `${o.id} ${o.label}`.toLowerCase();
    if (words.every((w) => text.includes(w))) found.push(toSuggestion(o));
    if (found.length === MAX_SUGGESTIONS) break;
  }
  return found;
}

interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

/** An item's HS code; online shops with FBR on search FBR's list by code or words ("soap"). */
export function HsCodeField({ value, onChange, error }: FieldProps) {
  const { t } = useTranslation("items");
  const codes = useFbrList("hsCodes");
  // Codes typed with or without the dot match FBR's 3401.1100.
  const typed = /^[\d.]+$/.test(value.trim()) ? value.replace(/\D/g, "").replace(/^(\d{4})(\d)/, "$1.$2") : value;
  const suggestions = React.useMemo(
    () => matching(codes, typed, (o) => ({ value: o.id, label: o.id, detail: o.label })),
    [codes, typed],
  );
  return (
    <SuggestInput
      label={t("form.hsCode")}
      hint={codes.length ? t("form.hsCodeSearchHint") : t("form.hsCodeHint")}
      placeholder="3401.1100"
      value={value}
      onValueChange={onChange}
      suggestions={suggestions}
      error={error}
    />
  );
}

/** A text detail FBR names from its own list (a unit, a sale type): suggested from that list, kept exactly as FBR writes it. */
export function FbrListField({
  list,
  label,
  hint,
  value,
  onChange,
  error,
}: FieldProps & { list: "units" | "saleTypes"; label: string; hint?: string }) {
  const options = useFbrList(list);
  const suggestions = React.useMemo(
    () => matching(options, value, (o) => ({ value: o.label, label: o.label })),
    [options, value],
  );
  return (
    <SuggestInput label={label} hint={hint} value={value} onValueChange={onChange} suggestions={suggestions} error={error} />
  );
}
