import { useTranslation } from "react-i18next";
import { Select } from "@business-suite/ui";
import { PROVINCES, type Province } from "@business-suite/types";

/** FBR's province list (tax invoices and FBR need it), for the shop and for customers. */
export function ProvinceSelect({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: Province | null | undefined;
  onChange: (value: Province) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <Select
      label={label}
      hint={hint}
      placeholder={t("provinces.choose")}
      value={value ?? ""}
      onValueChange={(v) => onChange(v as Province)}
      options={PROVINCES.map((p) => ({ value: p, label: t(`provinces.${p}`) }))}
    />
  );
}
