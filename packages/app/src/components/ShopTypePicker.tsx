import { useTranslation } from "react-i18next";
import { Input, cn } from "@business-suite/ui";
import { BUSINESS_TYPE_OPTIONS, type OnboardingBusinessType } from "../lib/options";

/**
 * "What kind of shop?" as picture tiles (plans/research/shop-types.md), used at sign-up and in
 * Settings → Profile. Native radios under the styling (arrow keys, screen readers); the chosen
 * type's examples show under the tiles, and "Other" asks what the shop sells.
 */
export function ShopTypePicker({
  value,
  onChange,
  other,
  onOtherChange,
  error,
}: {
  value: OnboardingBusinessType | null;
  onChange: (type: OnboardingBusinessType) => void;
  other: string;
  onOtherChange: (text: string) => void;
  error?: string;
}) {
  const { t } = useTranslation("onboarding");
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-body font-medium text-neutral-800">{t("businessTypeLabel")}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {BUSINESS_TYPE_OPTIONS.map(({ value: type, icon: Icon }) => {
          const checked = value === type;
          return (
            <label
              key={type}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-white px-3 py-2 transition-colors",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500",
                checked ? "border-accent-500 bg-accent-50" : "border-neutral-200 hover:border-neutral-300",
              )}
            >
              <input type="radio" name="businessType" checked={checked} onChange={() => onChange(type)} className="sr-only" />
              <Icon className={cn("h-5 w-5 shrink-0", checked ? "text-accent-600" : "text-neutral-500")} aria-hidden="true" />
              <span className="min-w-0 text-body font-medium leading-tight text-neutral-900">{t(`businessType.${type}`)}</span>
            </label>
          );
        })}
      </div>
      {value && value !== "other" && <p className="text-caption text-neutral-500">{t(`businessTypeHint.${value}`)}</p>}
      {value === "other" && (
        <Input
          label={t("businessTypeOtherLabel")}
          placeholder={t("businessTypeOtherPlaceholder")}
          maxLength={60}
          value={other}
          onChange={(e) => onOtherChange(e.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-caption text-danger-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}
