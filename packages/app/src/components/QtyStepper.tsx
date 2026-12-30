import { Minus, Plus } from "lucide-react";
import { cn } from "@business-suite/ui";
import { roundQty } from "@business-suite/core/client";

/**
 * − quantity +, from 1 (the register's cart, a bill's line on a phone). `decimals`: how many decimals the
 * item's unit takes (0 = whole numbers; 3 = 1.250 kg).
 * `compact`: smaller on big screens (many lines in view), full touch size on phones.
 */
export function QtyStepper({
  value,
  onChange,
  labels,
  id,
  decimals,
  compact,
  className,
}: {
  value: number;
  onChange: (qty: number) => void;
  labels: { qty: string; less: string; more: string };
  id?: string;
  decimals?: number;
  compact?: boolean;
  className?: string;
}) {
  const square = compact ? "h-8 w-7 max-md:h-10 max-md:w-10" : "h-10 w-10";
  return (
    <div className={cn("flex items-center rounded-lg border border-neutral-300 bg-white", className)}>
      <button
        type="button"
        onClick={() => onChange(roundQty(value - 1))}
        disabled={value <= 1}
        aria-label={labels.less}
        className={cn("flex items-center justify-center text-neutral-600 hover:text-neutral-900 disabled:opacity-40", square)}
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        id={id}
        type="number"
        inputMode={decimals ? "decimal" : "numeric"}
        min={1}
        step={decimals ? "any" : 1}
        value={value}
        onChange={(e) => {
          const typed = Number(e.target.value);
          onChange((decimals ? roundQty(typed) : Math.floor(typed)) || 1);
        }}
        // A mouse wheel over the box must never change the quantity.
        onWheel={(e) => e.currentTarget.blur()}
        onFocus={(e) => e.currentTarget.select()}
        aria-label={labels.qty}
        className={cn(
          "no-spinner border-x border-neutral-200 bg-transparent text-center text-body tabular-nums focus-visible:outline-none max-md:text-[16px]",
          compact ? "h-8 w-9 grow max-md:h-10 max-md:w-14" : "h-10 w-14",
        )}
      />
      <button
        type="button"
        onClick={() => onChange(roundQty(value + 1))}
        aria-label={labels.more}
        className={cn("flex items-center justify-center text-neutral-600 hover:text-neutral-900", square)}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
