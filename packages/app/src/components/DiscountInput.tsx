import { useTranslation } from "react-i18next";
import { cn } from "@business-suite/ui";
import { NO_DISCOUNT, type BillDiscountValue } from "../lib/bill-discount";

/** A discount on a bill or one of its lines: the number, and a button that switches it between % and Rs. */
export function DiscountInput({
  value = NO_DISCOUNT,
  label,
  onChange,
  className,
}: {
  value?: BillDiscountValue;
  /** What it's a discount on, for screen readers ("Discount on Chai Cup"). */
  label: string;
  onChange: (value: BillDiscountValue) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const percent = value.kind === "percent";
  const switchLabel = `${label}: ${t(percent ? "billDiscount.inRupees" : "billDiscount.inPercent")}`;
  return (
    <div
      className={cn(
        "flex h-9 overflow-hidden rounded-md border border-neutral-300 bg-white focus-within:ring-2 focus-within:ring-accent-500",
        className,
      )}
    >
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={percent ? 100 : undefined}
        step="any"
        placeholder="0"
        value={value.value ?? ""}
        onChange={(e) => {
          const typed = e.target.value === "" ? undefined : Math.max(0, Number(e.target.value));
          onChange({ ...value, value: typed && percent ? Math.min(typed, 100) : typed });
        }}
        // A mouse wheel over the box must never change the discount.
        onWheel={(e) => e.currentTarget.blur()}
        onFocus={(e) => e.currentTarget.select()}
        aria-label={label}
        className="no-spinner !min-h-0 w-full min-w-0 flex-1 bg-transparent px-1.5 text-end tabular-nums text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
      />
      <button
        type="button"
        onClick={() =>
          onChange({
            kind: percent ? "flat" : "percent",
            value: percent ? value.value : value.value && Math.min(value.value, 100),
          })
        }
        aria-label={switchLabel}
        title={switchLabel}
        className="!min-h-0 w-9 shrink-0 border-s border-neutral-200 bg-neutral-50 text-caption font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500"
      >
        {percent ? "%" : t("billDiscount.rupees")}
      </button>
    </div>
  );
}
